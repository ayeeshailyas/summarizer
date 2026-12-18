# ClearPage Summarizer

A Chrome and Microsoft Edge extension that summarizes the readable text of the current page or text selected with the mouse. It supports the OpenRouter and Groq chat completions APIs.

## Install for development

1. Download or clone this repository.
2. Open `chrome://extensions` in Chrome or `edge://extensions` in Edge.
3. Turn on **Developer mode** and choose **Load unpacked**.
4. Select this project folder.
5. Open the extension, expand **AI provider settings**, select OpenRouter or Groq, enter that provider's API key and model, then save.
6. Select text on a webpage and open the extension to summarize the selection, or choose **Scan entire page**.

The default models are `openai/gpt-4o-mini` for OpenRouter and `openai/gpt-oss-20b` for Groq. You can enter any compatible model available to your provider account. Groq uses its OpenAI-compatible chat completions endpoint. The API key is stored in the browser's local extension storage. It is not sent to this project's GitHub repository, but anyone with access to your browser profile may be able to access it. Page or selection text is sent to the selected provider when you request a summary.

Some browser-internal pages, extension stores, and other restricted pages do not allow extensions to read their content.

## Package locally

On Windows PowerShell, run:

```powershell
.\scripts\package.ps1
```

The installable extension archive is written to `dist\clearpage-summarizer.zip`. In Chrome or Edge, extract the archive and use **Load unpacked** to select the extracted folder.

## Publish a GitHub release

Push this project to a GitHub repository, then create and push a version tag:

```bash
git tag v1.0.0
git push origin v1.0.0
```

The GitHub Actions workflow packages the extension and attaches `clearpage-summarizer.zip` to a GitHub release for that tag. Update the version in `manifest.json` before tagging a later release.
