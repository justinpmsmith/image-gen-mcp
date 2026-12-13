# image-gen-mcp

MCP server to generate and edit images through [OpenRouter](https://openrouter.ai)'s Image API, designed as a [goose](https://goose-docs.ai) extension.

One small tool, minimal prompt overhead: `generate_image` with optional reference images for editing. Images are saved to the project folder and a low-resolution preview is returned inline to the chat.

## How it works

- Single MCP tool: `generate_image(prompt, input_image?, model?, aspect_ratio?, output_dir?)`
  - No `input_image` → text-to-image
  - One or more `input_image` (paths or URLs) → reference-guided generation / editing
- Second tool: `list_image_models` — the recommended lineup (maintained in `models.json`) grouped by role with **live pricing** from OpenRouter (`all=true` for the full catalog)
- Model slugs are validated against the live catalog; unknown models fail with the valid options listed
- Edit capability is curated (the catalog's reference flag doesn't distinguish style-guidance from content editing) — only verified content editors are treated as edit-capable
- Reference images are always optional; the agent decides when editing is appropriate and confirms with the user before switching models
- Output: numbered files (`img_001.png`, ...) saved to `<current project>/images` by default (overridable per call via `output_dir`)
- Returns: short text (path, size, model, cost) + a ~512px JPEG preview (keeps agent context small)

## Requirements

- **Node.js ≥ 18** (uses built-in `fetch`) — check with `node --version`
- **OpenRouter API key** with image-capable credit

## Setup in goose (per machine)

Follow the walkthrough skill in [`skills/goose-setup/SKILL.md`](skills/goose-setup/SKILL.md) — an agent with that skill installed can walk a user through the whole thing interactively. Summary:

1. Clone this repo, then `npm install` inside it
2. Set a Windows user environment variable `MEDIAMCP_API_KEY` to an OpenRouter key
3. goose Desktop → Extensions → Add custom extension:
   - Name: `Image Generation` · Type: `STDIO`
   - Command: `node <path-to-repo>\image-server.mjs`
   - Timeout: `300`
   - Env vars: empty (key comes from the user env var)
4. Copy `skills/image-generation/SKILL.md` to `%USERPROFILE%\.agents\skills\image-generation\SKILL.md`
5. Restart goose Desktop, start a chat, ask for an image

## The two skills

| Skill | Purpose | Install to |
|---|---|---|
| [`skills/image-generation`](skills/image-generation/SKILL.md) | Teaches the agent the workflow: model-selection ceremony (present defaults with prices, wait for the user), when to reference vs. regenerate, filename reporting, cost etiquette | `%USERPROFILE%\.agents\skills\image-generation\` (global) or `<project>\.agents\skills\` |
| [`skills/goose-setup`](skills/goose-setup/SKILL.md) | Lets an agent walk a user through installing this repo as an extension + installing the usage skill | `%USERPROFILE%\\.agents\skills\goose-setup\` (only on machines where you want setup help) |

## Recommended lineup

The lineup and per-role defaults live in [`models.json`](models.json) — the single source of truth, read live by the server on every call (edits take effect without a session restart):

- **Generation — default: `openai/gpt-image-2`** — sharpest instruction-following; variable cost; picks its own canvas size unless `aspect_ratio` is set
- **Generation — budget: `krea/krea-2-medium-turbo`** — flat $0.015/image, consistent style
- **Editing — default: `google/gemini-2.5-flash-image`** — changes only what you ask, preserves the rest; also a solid generator

`list_image_models` presents this lineup grouped by role with live prices; users can still name any of OpenRouter's ~24 image models.

## Development

```bash
npm install
# one-shot test over stdio (exactly what goose does):
set MEDIAMCP_API_KEY=sk-or-... 
node test-server.mjs                      # text-to-image into ./test-output
node test-server.mjs --list               # exercise list_image_models
node test-server.mjs --ref path\to.png    # reference-guided generation
node test-server.mjs --model google/gemini-2.5-flash-image --prompt "..."
node test-server.mjs --badmodel           # see validation error
```

The MCP server itself is a single file, [`image-server.mjs`](image-server.mjs): plain JSON-RPC over stdio, no MCP SDK. Agent-facing instructions live in three places inside it (server `instructions`, tool `description`s, and contextual result/error messages) — the skills docs carry the long-form workflow rules.

### Notes / known limits

- `list_image_models` pricing for token-billed models is shown per 1k output tokens (typical image ≈ 1–1.5k tokens); exact per-image cost is returned by the API with each generation (`usage.cost`)
- Pasted screenshots cannot be used as edit references directly (the agent can see them but can't extract bytes); drag-and-drop a file or give a path — see the skill's §5
- `jimp` is the only runtime dependency (used to build the inline preview)
- Not covered yet: clipboard-paste save tool, image-to-video, gallery UI

## Security

- The API key is never stored in this repo; it lives in each machine's environment (or goose's own secret storage if entered via the extension dialog)
- Reference files are read from local disk only for the paths explicitly passed by the agent
