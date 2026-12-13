---
name: goose-image-setup
description: Walk a user through installing the image-gen-mcp server as a goose Desktop extension and installing its skills. Use when the user wants to set up image generation in goose, add the Image Generation extension, or troubleshoot that setup.
---

# Setting up image generation in goose

This walks the user through installing the `image-gen-mcp` server so goose can generate and edit images. Adapt paths to the user's machine as you go — never assume this skill's example paths are correct for them.

## Prerequisites to verify first

1. **Node.js ≥ 18** — run `node --version`. If missing or too old, send the user to https://nodejs.org before anything else.
2. **The repo checkout** — ask the user where they cloned/extracted `image-gen-mcp`, or search for `image-server.mjs` (e.g. under their projects folder). This is `<repo>` from here on.
3. **Dependencies** — run `npm install` inside `<repo>`. Succeeds quietly; errors here mean Node/npm problems — report them verbatim.
4. **API key** — the server needs an OpenRouter API key in the environment variable `MEDIAMCP_API_KEY`. Check: `[Environment]::GetEnvironmentVariable('MEDIAMCP_API_KEY','User')` (PowerShell). If unset:
   - The user creates a key at https://openrouter.ai/keys (they should not paste it into the chat).
   - Set it as a Windows user env var: they run `setx MEDIAMCP_API_KEY "sk-or-v1-..."` themselves, OR they will enter it directly in the extension dialog in step 3 (see variant A vs B below).
   - Newly set env vars only reach *new* processes — goose Desktop must be restarted afterwards to inherit it.

## Step 1 — Register the extension in goose Desktop

Have the user open goose Desktop → Extensions → **Add custom extension**, and fill in:

| Field | Value |
|---|---|
| Extension Name | `Image Generation` |
| Type | `STDIO` |
| Description | `Generate and edit images via OpenRouter. Saves files to the project folder.` |
| Command | `node <repo>\image-server.mjs` (use the user's actual repo path) |
| Timeout | `300` |
| Environment Variables | see below |

**Environment variables — two variants:**
- **Variant A (recommended)**: leave empty; the key comes from the `MEDIAMCP_API_KEY` user env var set above.
- **Variant B (no env var)**: add a row `MEDIAMCP_API_KEY` = their key directly in the dialog. Note: this stores the key in goose's own storage on this machine; fine for single-user machines, less tidy for shared ones.

## Step 2 — Install the usage skill

Copy `<repo>\skills\image-generation\SKILL.md` into the user's global skills directory so it works in every project:

```powershell
New-Item -ItemType Directory -Force "$env:USERPROFILE\.agents\skills\image-generation" | Out-Null
Copy-Item "<repo>\skills\image-generation\SKILL.md" "$env:USERPROFILE\.agents\skills\image-generation\SKILL.md" -Force
```

(Goose also accepts project-level `.agents/skills/` if the user prefers scoping to one project.)

## Step 3 — Verify

1. Restart goose Desktop (or start a new session) so the new extension and env are loaded.
2. In a new chat in any project folder, ask: *"generate an image of a lighthouse at dusk, aspect ratio 16:9"*.
3. Expected behavior: the agent loads the image-generation skill, presents model options with prices, asks the user to choose, generates, shows a preview inline, and reports the saved file name and folder (`<project>\images\...`).

## Troubleshooting

- **"No API key" error from the tool** → env var not visible to goose: was Desktop restarted after `setx`? Is Variant B's env row actually added?
- **Extension fails to start / tool never appears** → check the Command path (exact, no quotes needed, must point at `image-server.mjs`), and that `npm install` ran in `<repo>`.
- **"Unknown image model ..." error** → the agent invented a slug; it should call `list_image_models`. If errors persist, the OpenRouter key may lack credit — check https://openrouter.ai/credits.
- **Image saved but no preview shown** → cosmetic only; the full file is on disk at the reported path.
- **Changes to the server don't take effect** → extension processes start per session; start a NEW goose session after editing files.
