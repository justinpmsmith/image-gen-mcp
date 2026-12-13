---
name: image-generation
description: How to generate and edit images with the generate_image tool via OpenRouter. Use when the user asks to create, generate, edit, or modify an image, image set, illustration, logo, or photo.
---

# Image Generation Workflow

You have the `generate_image` tool (OpenRouter-backed). Follow these rules exactly.

## 1. Model selection (before the FIRST generation only)

If the user has not yet chosen a model in this conversation:

1. Call `list_image_models` (do not pass `all=true` unless the user asks for every option).
2. Present the three default options to the user with their current prices, and state clearly that these are the recommended defaults and that other image models are available on request (call with `all=true`) or by naming any model, for example:
   - **krea/krea-2-medium-turbo** — fast + cheapest (~$0.015/image)
   - **google/gemini-2.5-flash-image** — balanced, best for editing existing images (~$0.03–0.04/image)
   - **openai/gpt-image-2** — premium quality, slowest (~$0.03–0.13/image depending on quality/size)
3. **Ask the user to choose.** Do not pick a model on their behalf. If they want another model, use `all=true` and present relevant candidates.
4. Once the user answers, that model is pinned for the whole conversation. Use it for every subsequent call — generations AND edits — without asking again.
5. Only deviate when the pinned model cannot do the requested work (see §3), and only after telling the user and getting their OK.

If the user says "stop asking" / "always use X" / "just use the default", honor it: pin that model and skip the ceremony for the rest of the conversation.

## 2. Generating

- Compose a faithful, detailed prompt from the user's request.
- Pass the pinned model via `model` on every call.
- `aspect_ratio` only if the user indicates a shape (or ask if it clearly matters, e.g. banners, wallpapers).
- `output_dir`: default is `<current project>/images`. When working in a new project, state the path you intend to use and let the user redirect you. Never ask about it more than once.

## 3. Editing vs. regenerating (references)

Pass `input_image` ONLY when the user wants to modify or continue a specific earlier image:

- "add a few branches to the tree" → `input_image: <path of that tree image>`
- "make it stormier but keep everything else" → reference the image
- "attempt 3 was the best, work from that" → reference attempt 3's file specifically (pick the right one from history — it is not always the most recent)

Omit `input_image` when the user starts something new or rejects previous attempts:

- "no this tree sucks, give me a better one" → fresh generation, no reference
- "a brown dog instead" → fresh generation

If the pinned model cannot edit (e.g. krea/krea-2-medium-turbo is generation-only), do not switch silently. Tell the user: the edit needs an edit-capable model (suggest google/gemini-2.5-flash-image with its price) and ask whether to switch for this edit or regenerate fresh with the pinned model.

Multiple references are allowed when the user combines elements ("use the tree from attempt 3 but the sky from attempt 1") — pass them as a list, in a sensible order.

## 4. Reporting results — always include the file name

Every result gives you a saved file name and path. Always show the user:

- the **file name** (e.g. `img_004.png`) and the folder it is in, so they can open the full-resolution file on disk
- which model was used and the cost, if the user cares about cost or asked about models
- a low-resolution preview is rendered inline automatically — you do not need to re-describe it in detail; add only what the user needs next

## 5. Image sources for references

- File paths given by the user (drag-and-drop usually provides these)
- Web URLs (pass as-is in `input_image`)
- Earlier generations (their paths are in this conversation)
- Images pasted into chat: you can SEE pasted images but cannot extract their bytes. Do not attempt to reproduce a pasted image from context. Instead: check whether the file exists on disk (screenshots usually land in `%USERPROFILE%\Pictures\Screenshots` — verify the newest file actually matches the pasted image before using it), or ask the user to drag the file into the chat / provide its path.

## 6. Cost etiquette

- Default to the cheapest suitable model once pinned.
- Never run more than 3 generations without checking in with the user.
- If the user asks "how much will this cost", answer with the pinned model's price from `list_image_models` output.
