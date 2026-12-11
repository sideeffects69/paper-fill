# Found & Forward Journal Studio

Production-ready editorial blog studio with **auto-detected article formats** (guides, tutorials, explainers, comparisons, listicles, trend analysis, and product reviews), a **built-in Research Web Browser for offline local AI**, **SEO/GEO auditing**, and multi-engine support for **LM Studio (Qwen)**, **Ollama**, custom local OpenAI-compatible servers, and **Cloud Gemini**.

---

## Quick Start in VS Code

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Create your `.env` file**
   ```bash
   cp .env.example .env
   ```

3. **Connect your Local AI (100% Free, No Subscription)**
   - **Option A — LM Studio (Great GUI for Qwen / GGUF):**
     1. Open **LM Studio**, load a model (e.g. `Qwen 2.5 7B Instruct` or `Qwen 3 8B`).
     2. Set **Context Length** to `8192` and keep GPU offload maxed.
     3. Go to **Developer → Start Server** (default `http://127.0.0.1:1234/v1`).
     4. Open the **Local AI & Web** tab inside the app, select **LM Studio**, and click **Scan Local PC**.
   - **Option B — Ollama (Zero-Config Background Engine):**
     1. Install Ollama from `https://ollama.com`.
     2. Pull a fast 8GB-VRAM model:
        ```bash
        ollama pull qwen2.5:7b
        ```
     3. Open the **Local AI & Web** tab in the app, select **Ollama**, and click **Scan Local PC**.
   - **Option C — Cloud AI (Google Gemini):**
     1. Set `GEMINI_API_KEY=...` in `.env` and select **Auto / Cloud Gemini**.

4. **Start in VS Code**
   - Press **`F5`** (uses `.vscode/launch.json`), or run:
     ```bash
     npm run dev
     ```
   - Open `http://localhost:3000` (or use VS Code's built-in **Simple Browser: Show** command).

---

## Recommended Free Models for 8GB VRAM / 16GB RAM (e.g. RTX 2060 Super)

| Model | Approx VRAM | Ollama Command | Best For |
| --- | --- | --- | --- |
| **Qwen 2.5 7B Instruct (Q4_K_M)** | ~4.7 GB | `ollama pull qwen2.5:7b` | Best overall for reliable JSON + clean SEO blogs |
| **Qwen 3 8B (Q4_K_M)** | ~5.2 GB | `ollama pull qwen3:8b` | Deeper research & analysis (auto-strips `<think>` tags) |
| **Llama 3.1 8B Instruct (Q4_K_M)** | ~4.9 GB | `ollama pull llama3.1:8b` | Warm, natural human blog prose |
| **Gemma 3 4B (Q4_K_M)** | ~3.3 GB | `ollama pull gemma3:4b` | Ultra-fast drafting with maximum VRAM headroom |

---

## Built-In Research Web Browser (Internet Access for Offline Local AI)

Local LM Studio and Ollama models do not have native web access—this app provides a built-in **Research Web Browser** on the **Local AI & Web** tab:

- **AI Auto-Browse:** Your offline local AI plans 2–3 targeted search queries, and our Node backend searches **DuckDuckGo + Wikipedia** (or optional **SearXNG** / **Tavily**) with zero extra API keys.
- **Live Page Reader & Pinning:** Open any public `https://` web page directly, read the clean extracted text, **Pin** up to 5 pages to your reading list, and click **Write Blog Using These Pages** to ground Qwen / Ollama in real live sources.
- **8GB VRAM Context Budgeting:** Crawled excerpts are automatically sized so local 7B–8B models stay fast and accurate without overflowing context.

---

## Production Build & Scripts

```bash
npm run lint     # TypeScript check
npm test         # Run full automated test suite
npm run build    # Build production frontend bundle to dist/
NODE_ENV=production npm start
```
