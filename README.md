# Simple WebUI

Simple WebUI is a lightweight, self-hosted web interface for interacting with locally running AI models through [Ollama](https://ollama.com/). Designed with simplicity, performance, and usability in mind, it provides a clean and modern environment for managing conversations and working with local language models without unnecessary complexity or resource overhead.

Simple WebUI gives you a clean browser-based alternative to chatting in the terminal. It runs on the Python standard library and stores your chats locally on the machine running the server.

![Simple WebUI](assets/screenshot.png)

## Features

**Chat**
- Streaming responses with Markdown rendering, formatted code blocks and one-click copy
- Reasoning models: `<think>` blocks and Ollama's `thinking` field appear as a collapsible "Thought process"
- Drag and drop or paste images and text files to attach them
- Attached files appear as cards in the conversation (name, type, size, line count, and an optional Preview) instead of being pasted into your message; the model still receives the file contents
- Export any chat from the Export dialog as PDF, Word (.docx), Markdown, a standalone web page, plain text or a JSON backup; the exports include a title block, code blocks with colors, tables, attachments and optional reasoning, and work without internet access
- **Export PDF** downloads the file directly (no print window). Pages are drawn by the browser so any language, including Arabic, CJK and emoji, looks right, and Latin text is searchable and copyable through an invisible text layer. If a browser can't draw the pages, the print window opens as a fallback, and **Print instead** is available in the dialog if you prefer a vector PDF from the print dialog
- Stop generation at any time with the stop button or `Esc`
- Regenerate the last reply, or edit and resend any of your messages
- Token count and speed shown under each reply

**Model discovery and downloads**
- Open **Discover & download models** from the model picker to browse popular Ollama models, like the library on ollama.com
- Search, filter by Tools, Vision, Thinking, Code or Embedding, pick a size, and download with a live progress bar, speed, and a Cancel button (a cancelled download resumes when you start it again)
- Or type any model name, such as `llama3.2:3b` or `hf.co/user/repo`, to download it directly
- A small progress pill stays on screen if you close the panel while a model downloads
- The **Installed** tab lists your models with size, parameters and quantization, lets you switch to one, and lets the admin delete models
- The list is read live from ollama.com when the server can reach it, and falls back to the built-in `catalog.json` when it can't (the panel says which one you are seeing)

**Models**
- Automatically lists the models installed in Ollama
- Model picker sits in the message box at the bottom of the page and remembers your choice
- Model loading is manual: use the single **Start / Stop** control beside the model selector
- The selected model is never loaded automatically on sign-in or when selected
- Sending is blocked until the selected model is running; a short notice tells the user to start it first
- A green status dot shows whether the selected model is loaded in Ollama
- Refresh the model list without reloading the page
- Set `KEEP_ALIVE` (default `30m`) to change the load-control endpoint's default residency period
- The sidebar header uses Simple WebUI branding, with the hide-history control on the right

**Accounts and history**
- First run asks you to create a username and password, saved in `config.json` (the password is stored as a salted hash, never as plain text)
- Every time you open, reload or leave the page you are signed out, so the sign-in screen always comes first; change your password or sign out manually from Settings
- If the page stops checking in (browser crash, laptop asleep), the server ends the session after 2 minutes
- The first account you create is the admin. In Settings, the admin can add or remove users; each user signs in separately and has a private history
- Chats are saved on disk in `history/<username>/`, one JSON file per chat, so they survive clearing your browser and work from any browser
- Chats grouped by date (Today, Yesterday, Previous 7 days, and so on)
- Create named folders, collapse or expand them, and move multiple chats into each folder
- Rename or delete folders; deleting a folder keeps its chats and returns them to the main history
- Search across chat titles and message text
- Pin chats to the top, rename chats, and move chats between folders
- Click the chat title for Rename, Pin, Duplicate, Clear and Delete
- Delete chats with an Undo option
- Drag the edge of the sidebar to resize it (double-click the edge to reset, or focus it and use the arrow keys); the width is remembered
- Hide the sidebar with a button or `Ctrl+B`; on phones it opens as a slide-in drawer

**Export and import**
- Export the current chat as Markdown, plain text or JSON
- Export a chat as PDF, Markdown, JSON or TXT
- Copy a whole chat as Markdown
- Export all chats to a single JSON file and import them back

**Generation settings**
- Temperature, context length, Top P, max output tokens, Top K and Min P
- Thinking control: model default, enabled, disabled, or low/medium/high/maximum reasoning where supported
- JSON output and JSON Schema constrained output
- Sampling options: seed, Top K, Top P, Min P, deprecated Typical P, token retention, repetition/presence/frequency penalties and stop sequences
- Runtime options: context size, CPU threads, batch size, draft token count, GPU settings and memory mapping
- Chat API controls: keep-alive, context truncation, context shifting, log probabilities and top log probabilities (shown in a collapsible token analysis panel)
- Settings are saved in the browser and mapped to the corresponding Ollama `/api/chat` request fields; unsupported legacy controls are not displayed

**Settings**
- System prompt applied to every chat
- Theme and text size

**Appearance**
- Black and gray theme with a matching light mode and a compact Simple WebUI identity
- Dark, Light or Match system, switchable from the sidebar or Settings, plus Small, Medium and Large text
- A clean empty screen with a randomly chosen welcome line ("Where should we begin?", "What can I help you with?" and more)

**Other**
- Centered, distraction-free layout
- Works on desktop and mobile
- Falls back to a built-in Markdown renderer if the CDN library can't load, so formatting still works offline

## Requirements

- Python 3.9 or newer
- [Ollama](https://ollama.com/) installed and running
- At least one model pulled into Ollama

No Python packages are needed.
## Contributing

Issues and pull requests are welcome. The project is intentionally small and dependency-free, so please keep new features lightweight and avoid adding build steps or packages.
