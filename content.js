if (!globalThis.clearPageContentScriptReady) {
  globalThis.clearPageContentScriptReady = true;
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message.type === "GET_PAGE") {
      const body = document.body?.innerText?.trim();
      if (!body) {
        sendResponse({ error: "No readable page text was found." });
        return;
      }

      sendResponse({
        title: document.title || "Untitled page",
        url: window.location.href,
        text: body
      });
    }
  });
}
