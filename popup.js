const CHUNK_SIZE = 12000;
const PREVIOUS_GROQ_DEFAULT = "llama-3.3-70b-versatile";
const DEFAULT_MODELS = {
  openrouter: "openai/gpt-4o-mini",
  groq: "openai/gpt-oss-20b"
};
const API_ENDPOINTS = {
  openrouter: "https://openrouter.ai/api/v1/chat/completions",
  groq: "https://api.groq.com/openai/v1/chat/completions"
};

const pageButton = document.getElementById("scan-page");
const selectionButton = document.getElementById("scan-selection");
const selectionHint = document.getElementById("selection-hint");
const providerInput = document.getElementById("provider");
const apiKeyInput = document.getElementById("api-key");
const modelInput = document.getElementById("model");
const resultSection = document.getElementById("result-section");
const resultTitle = document.getElementById("result-title");
const resultSource = document.getElementById("result-source");
const resultElement = document.getElementById("result");
const copyButton = document.getElementById("copy-summary");
const statusElement = document.getElementById("status");

let activeTabId;
let selectedText = "";
let latestSummary = "";
let suggestedModel = DEFAULT_MODELS.openrouter;

document.addEventListener("DOMContentLoaded", initialize);
pageButton.addEventListener("click", summarizePage);
selectionButton.addEventListener("click", summarizeSelection);
document.getElementById("save-settings").addEventListener("click", saveSettings);
copyButton.addEventListener("click", copySummary);
providerInput.addEventListener("change", updateProviderFields);

async function initialize() {
  const settings = await chrome.storage.local.get(["provider", "apiKey", "model"]);
  providerInput.value = settings.provider || "openrouter";
  suggestedModel = DEFAULT_MODELS[providerInput.value];
  apiKeyInput.value = settings.apiKey || "";
  const savedModel = settings.model === PREVIOUS_GROQ_DEFAULT && providerInput.value === "groq"
    ? DEFAULT_MODELS.groq
    : settings.model;
  modelInput.value = savedModel || suggestedModel;
  if (savedModel !== settings.model) {
    await chrome.storage.local.set({ model: savedModel });
  }
  updateProviderFields(false);

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) {
      throw new Error("Could not find the active tab.");
    }
    activeTabId = tab.id;
    await chrome.scripting.executeScript({ target: { tabId: activeTabId }, files: ["content.js"] });
    const response = await chrome.tabs.sendMessage(activeTabId, { type: "GET_SELECTION" });
    selectedText = response?.selection || "";
    selectionButton.disabled = selectedText.length === 0;
    selectionHint.textContent = selectedText
      ? `${selectedText.length.toLocaleString()} characters selected.`
      : "Select text on the page to enable this option.";
  } catch (error) {
    selectionHint.textContent = "This page does not allow extension access.";
    setStatus(error.message, true);
  }
}

async function saveSettings() {
  const provider = providerInput.value;
  const apiKey = apiKeyInput.value.trim();
  const model = modelInput.value.trim();
  if (!apiKey) {
    setStatus(`Enter a ${provider === "groq" ? "Groq" : "OpenRouter"} API key before saving.`, true);
    return;
  }
  if (!model) {
    setStatus("Enter an OpenRouter model identifier.", true);
    return;
  }

  await chrome.storage.local.set({ provider, apiKey, model });
  setStatus("Settings saved in this browser.");
}

async function summarizePage() {
  try {
    const response = await chrome.tabs.sendMessage(activeTabId, { type: "GET_PAGE" });
    if (response?.error) {
      throw new Error(response.error);
    }
    await summarizeText(response.text, `Page summary`, `${response.title} · ${response.url}`);
  } catch (error) {
    setStatus(error.message || "Could not read the page.", true);
  }
}

async function summarizeSelection() {
  if (!selectedText) {
    setStatus("Select some text on the page, then reopen the extension.", true);
    return;
  }
  await summarizeText(selectedText, "Selection summary", "Text selected on this page");
}

async function summarizeText(text, heading, source) {
  const settings = await chrome.storage.local.get(["provider", "apiKey", "model"]);
  const provider = settings.provider || providerInput.value;
  const apiKey = settings.apiKey || apiKeyInput.value.trim();
  const model = settings.model || modelInput.value.trim() || DEFAULT_MODELS[provider];
  if (!apiKey) {
    document.getElementById("settings").open = true;
    setStatus(`Add your ${provider === "groq" ? "Groq" : "OpenRouter"} API key in settings to get started.`, true);
    return;
  }

  setBusy(true);
  resultSection.hidden = false;
  copyButton.hidden = true;
  resultTitle.textContent = heading;
  resultSource.textContent = source;
  resultElement.textContent = "";

  try {
    const chunks = splitIntoChunks(text, CHUNK_SIZE);
    let summary;
    if (chunks.length === 1) {
      setStatus("Summarizing…");
      summary = await requestSummary(provider, apiKey, model, chunks[0], false);
    } else {
      const partialSummaries = [];
      for (let index = 0; index < chunks.length; index += 1) {
        setStatus(`Reading section ${index + 1} of ${chunks.length}…`);
        partialSummaries.push(await requestSummary(provider, apiKey, model, chunks[index], true));
      }
      setStatus("Combining section summaries…");
      summary = await requestSummary(provider, apiKey, model, partialSummaries.join("\n\n"), false);
    }
    latestSummary = summary;
    renderSummary(summary);
    copyButton.hidden = false;
    setStatus("Summary ready.");
  } catch (error) {
    setStatus(error.message, true);
  } finally {
    setBusy(false);
  }
}

async function requestSummary(provider, apiKey, model, text, isSection) {
  const instructions = isSection
    ? "Summarize this section of a longer page as concise bullet points. Preserve important facts, names, figures, dates, and conclusions. Never use a table. Do not invent details."
    : "Create a clear, easy-to-scan summary for a narrow browser popup. Never use a markdown table. Start with a brief **Overview** (1–3 sentences), then use short headings and concise bullets for the key points. Add relevant sections such as **Dates & deadlines**, **Eligibility**, **Costs & funding**, or **How to apply** when the source contains those details; omit sections that do not apply. Preserve names, dates, amounts, caveats, and conclusions exactly. Avoid repetition and do not invent facts.";
  const headers = {
    Authorization: `Bearer ${apiKey}`,
    "Content-Type": "application/json"
  };
  if (provider === "openrouter") {
    headers["HTTP-Referer"] = "https://github.com/";
    headers["X-Title"] = "ClearPage Summarizer";
  }

  const response = await fetch(API_ENDPOINTS[provider], {
    method: "POST",
    headers,
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: instructions },
        { role: "user", content: text }
      ],
      temperature: 0.2
    })
  });

  if (!response.ok) {
    const details = await response.text();
    const providerName = provider === "groq" ? "Groq" : "OpenRouter";
    throw new Error(`${providerName} returned ${response.status}: ${details.slice(0, 400)}`);
  }

  const data = await response.json();
  const summary = data.choices?.[0]?.message?.content;
  if (typeof summary !== "string" || !summary.trim()) {
    throw new Error("OpenRouter returned an empty summary. Check the selected model and try again.");
  }
  return summary.trim();
}

function renderSummary(summary) {
  resultElement.replaceChildren();
  const lines = summary.split(/\r?\n/);
  let list;

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].trim();
    if (!line) {
      list = null;
      continue;
    }

    if (line.startsWith("|") && index + 1 < lines.length && isTableSeparator(lines[index + 1])) {
      list = null;
      index = renderTable(lines, index);
      continue;
    }

    const heading = line.match(/^(#{1,3})\s+(.+)$/);
    if (heading) {
      list = null;
      const element = document.createElement(heading[1].length === 1 ? "h3" : "h4");
      appendInlineText(element, heading[2]);
      resultElement.appendChild(element);
      continue;
    }

    const bullet = line.match(/^[-*+]\s+(.+)$/);
    const numbered = line.match(/^\d+[.)]\s+(.+)$/);
    if (bullet || numbered) {
      const listType = bullet ? "ul" : "ol";
      if (!list || list.tagName.toLowerCase() !== listType) {
        list = document.createElement(listType);
        resultElement.appendChild(list);
      }
      const item = document.createElement("li");
      appendInlineText(item, (bullet || numbered)[1]);
      list.appendChild(item);
      continue;
    }

    list = null;
    const paragraph = document.createElement("p");
    appendInlineText(paragraph, line);
    resultElement.appendChild(paragraph);
  }
}

function isTableSeparator(line) {
  const cells = splitTableRow(line.trim());
  return cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell));
}

function splitTableRow(line) {
  return line
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

function renderTable(lines, headerIndex) {
  const headers = splitTableRow(lines[headerIndex]);
  const facts = document.createElement("dl");
  facts.className = "summary-facts";
  let index = headerIndex + 2;

  while (index < lines.length && lines[index].trim().startsWith("|")) {
    const values = splitTableRow(lines[index]);
    const card = document.createElement("div");
    card.className = "summary-fact";
    values.forEach((value, cellIndex) => {
      if (!value) {
        return;
      }
      const label = document.createElement("dt");
      label.textContent = headers[cellIndex] || `Detail ${cellIndex + 1}`;
      const detail = document.createElement("dd");
      appendInlineText(detail, value);
      card.append(label, detail);
    });
    facts.appendChild(card);
    index += 1;
  }

  resultElement.appendChild(facts);
  return index - 1;
}

function appendInlineText(container, text) {
  const pattern = /(\*\*[^*]+\*\*|__[^_]+__|`[^`]+`|\*[^*]+\*|_[^_]+_)/g;
  let lastIndex = 0;
  let match;

  while ((match = pattern.exec(text)) !== null) {
    container.appendChild(document.createTextNode(text.slice(lastIndex, match.index)));
    const token = match[0];
    const isBold = token.startsWith("**") || token.startsWith("__");
    const element = document.createElement(isBold ? "strong" : token.startsWith("`") ? "code" : "em");
    element.textContent = token.slice(isBold || token.startsWith("`") ? 2 : 1, -(isBold || token.startsWith("`") ? 2 : 1));
    container.appendChild(element);
    lastIndex = pattern.lastIndex;
  }

  container.appendChild(document.createTextNode(text.slice(lastIndex)));
}

function updateProviderFields(updateModel = true) {
  const provider = providerInput.value;
  apiKeyInput.placeholder = provider === "groq" ? "gsk_…" : "sk-or-v1-…";
  if (updateModel && (!modelInput.value.trim() || modelInput.value === suggestedModel)) {
    modelInput.value = DEFAULT_MODELS[provider];
  }
  suggestedModel = DEFAULT_MODELS[provider];
}

function splitIntoChunks(text, maxLength) {
  const paragraphs = text.split(/\n{2,}/);
  const chunks = [];
  let current = "";

  for (const paragraph of paragraphs) {
    let remaining = paragraph.trim();
    while (remaining.length > maxLength) {
      if (current) {
        chunks.push(current);
        current = "";
      }
      chunks.push(remaining.slice(0, maxLength));
      remaining = remaining.slice(maxLength);
    }
    if (remaining) {
      if (current && current.length + remaining.length + 2 > maxLength) {
        chunks.push(current);
        current = remaining;
      } else {
        current = current ? `${current}\n\n${remaining}` : remaining;
      }
    }
  }
  if (current) {
    chunks.push(current);
  }
  return chunks.length ? chunks : [text];
}

async function copySummary() {
  try {
    await navigator.clipboard.writeText(latestSummary);
    setStatus("Summary copied to clipboard.");
  } catch (error) {
    setStatus(`Could not copy the summary: ${error.message}`, true);
  }
}

function setBusy(isBusy) {
  pageButton.disabled = isBusy;
  selectionButton.disabled = isBusy || selectedText.length === 0;
}

function setStatus(message, isError = false) {
  statusElement.textContent = message;
  statusElement.classList.toggle("error", isError);
}
