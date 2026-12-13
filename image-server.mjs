// image-server.mjs — minimal MCP stdio server for OpenRouter image generation.
// v1: single tool `generate_image`. No external MCP SDK; plain JSON-RPC over stdio.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Jimp from "jimp";

const API_URL = "https://openrouter.ai/api/v1/images";
const LINEUP_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), "models.json");

// ---- Recommended lineup (single source of truth: models.json) ----
// Read on every use so lineup edits take effect on the next tool call — no session restart.
// defaults: per-role go-to models; recommended: the group presented to users; verified_edit:
// models proven to do instruction-based content edits but kept out of the lineup (catalog
// flags don't distinguish style-references from content edits — e.g. krea ignores them).
function getLineup() {
  return JSON.parse(fs.readFileSync(LINEUP_FILE, "utf8"));
}
function lineupModel(lineup, slug) {
  return lineup.recommended.find((m) => m.id === slug);
}
function editCapable(lineup, slug) {
  return !!lineupModel(lineup, slug)?.edit || (lineup.verified_edit || []).includes(slug);
}

const apiKey = () => process.env.MEDIAMCP_API_KEY || process.env.OPENROUTER_API_KEY || "";

// ---- Model catalog (cached for the lifetime of the process) ----
let catalogCache = null;
async function getCatalog() {
  if (catalogCache) return catalogCache;
  const res = await fetch("https://openrouter.ai/api/v1/images/models", {
    headers: { Authorization: `Bearer ${apiKey()}` },
  });
  if (!res.ok) throw new Error(`Could not fetch model catalog (HTTP ${res.status})`);
  const json = await res.json();
  catalogCache = json.data || [];
  return catalogCache;
}

function describePricing(pricing) {
  const out = pricing
    .filter((p) => p.billable === "output_image")
    .map((p) =>
      p.unit === "image"
        ? `$${p.cost_usd}/image${p.variant ? ` (${p.variant})` : ""}`
        : `$${(p.cost_usd * 1000).toFixed(4)}/1k output tokens (a typical image is ~1k-1.5k tokens)`
    );
  return out.length ? out.join(", ") : "pricing unavailable";
}

async function priceFor(slug) {
  const res = await fetch(`https://openrouter.ai/api/v1/images/models/${slug}/endpoints`, {
    headers: { Authorization: `Bearer ${apiKey()}` },
  });
  if (!res.ok) return "pricing unavailable";
  const json = await res.json();
  const prices = (json.endpoints || []).map((e) => `${e.provider_name}: ${describePricing(e.pricing || [])}`);
  return prices.length ? prices.join("; ") : "pricing unavailable";
}

const TOOL_DESCRIPTION = `Generate an image from a text prompt using OpenRouter image models, with optional reference images for editing/composition.

Reference rules:
- Omit input_image for new concepts, restarts, or when the user is unhappy with previous results ("try again", "give me a better one") — regenerating fresh avoids anchoring on flaws.
- Pass input_image ONLY when the user wants to modify or continue a specific earlier image ("add branches to the tree", "make it stormier", "attempt 3 was best, change X"). Use the exact file path of that image from the conversation history — pick the one the user means, not necessarily the most recent.
- input_image accepts one path/URL or a list of them (models vary in how many they accept).

Output rules:
- output_dir: default is <cwd>/images. When starting work in a new project, confirm with the user whether to use the current project folder (state the path) or a location they prefer.
- Every result includes the saved file name — always show it to the user so they can open the full-resolution file on disk.

Model selection: if the user has not expressed a model preference yet, call list_image_models first and offer the recommended lineup grouped by role (★ marks the per-role default) with prices. Once chosen, keep the same model for all generations and edits in the conversation; confirm with the user before any switch. Mention the model if the user asks.`;

const LIST_TOOL_DESCRIPTION = `List available image models with current pricing.

Use this when the user asks about models, or before the FIRST generation in a conversation when the user has not expressed a model preference: present the recommended lineup grouped by role (★ marks the per-role default) with their prices and let the user pick (they may also name any other model). Once the user has picked, use that same model for all subsequent generations and edits in the conversation. If a requested edit is impossible with their chosen model, tell the user and offer the closest edit-capable option before switching. Announce any model change — never switch models silently.`;

const TOOLS = [
  {
    name: "generate_image",
    description: TOOL_DESCRIPTION,
    inputSchema: {
      type: "object",
      properties: {
        prompt: { type: "string", description: "What the image should show." },
        input_image: {
          description:
            "Optional reference image(s) for editing/composition: a local file path or URL, or a list of them.",
          oneOf: [{ type: "string" }, { type: "array", items: { type: "string" } }],
        },
        model: { type: "string", description: "Optional model slug. Defaults to the recommended generation model — see list_image_models." },
        aspect_ratio: { type: "string", description: 'Optional, e.g. "16:9", "1:1", "9:16".' },
        output_dir: { type: "string", description: "Optional folder for the saved image. Default: <cwd>/images." },
      },
      required: ["prompt"],
    },
  },
  {
    name: "list_image_models",
    description: LIST_TOOL_DESCRIPTION,
    inputSchema: {
      type: "object",
      properties: {
        all: { type: "boolean", description: "Set true to list every available image model, not just the recommended lineup." },
      },
    },
  },
];

async function listModels(args) {
  if (!apiKey()) throw new Error("No API key: set MEDIAMCP_API_KEY (or OPENROUTER_API_KEY) in the environment.");
  const catalog = await getCatalog();
  const lineup = getLineup();
  const lines = [];
  const describe = async (slug, star) => {
    const m = catalog.find((c) => c.id === slug);
    if (!m) {
      lines.push(`- ${slug} — not currently available`);
      return;
    }
    const rec = lineupModel(lineup, slug);
    const price = await priceFor(slug);
    lines.push(
      `- ${star ? "★ " : ""}${slug} — ${rec?.blurb || "see model description on openrouter.ai"}\n` +
        `  price: ${price}\n` +
        `  editing: ${editCapable(lineup, slug) ? "supports reference images" : "generation only"}`
    );
  };
  if (args?.all) {
    for (const slug of catalog.map((m) => m.id)) await describe(slug, false);
  } else {
    for (const role of ["generate", "edit"]) {
      lines.push(role === "generate" ? "Generation:" : "Editing:");
      for (const m of lineup.recommended.filter((r) => (r.use || []).includes(role))) {
        await describe(m.id, lineup.defaults[role] === m.id);
      }
      lines.push("");
    }
    lines.push(`(Full catalog has ${catalog.length} image models — call with all=true to see them.)`);
  }
  return { content: [{ type: "text", text: lines.join("\n") }] };
}

function nextFilePath(dir) {
  fs.mkdirSync(dir, { recursive: true });
  let n = 1;
  for (const f of fs.readdirSync(dir)) {
    const m = /^img_(\d+)\.png$/.exec(f);
    if (m) n = Math.max(n, Number(m[1]) + 1);
  }
  return path.join(dir, `img_${String(n).padStart(3, "0")}.png`);
}

function toReference(ref) {
  if (/^https?:\/\//i.test(ref)) {
    return { type: "image_url", image_url: { url: ref } };
  }
  const p = path.resolve(ref);
  if (!fs.existsSync(p)) throw new Error(`Reference image not found: ${ref}`);
  const b64 = fs.readFileSync(p).toString("base64");
  return { type: "image_url", image_url: { url: `data:image/png;base64,${b64}` } };
}

async function generateImage(args) {
  if (!apiKey()) throw new Error("No API key: set MEDIAMCP_API_KEY (or OPENROUTER_API_KEY) in the environment.");
  const prompt = String(args.prompt || "").trim();
  if (!prompt) throw new Error("prompt is required.");

  const refsRaw = args.input_image == null ? [] : [].concat(args.input_image);
  if (refsRaw.length > 16) throw new Error("At most 16 reference images are supported.");

  // Validate the requested model against the live catalog; never invent silently.
  const lineup = getLineup();
  let model = args.model || lineup.defaults.generate;
  let autoSwitched = false;
  const catalog = await getCatalog();
  const entry = catalog.find((c) => c.id === model);
  if (!entry) {
    const suggestions = lineup.recommended.map((m) => m.id).filter((s) => catalog.some((c) => c.id === s)).join(", ");
    throw new Error(`Unknown image model "${model}". Use one of: ${suggestions} — or call list_image_models for the full list.`);
  }
  if (refsRaw.length && !editCapable(lineup, model)) {
    if (args.model) {
      throw new Error(
        `Model ${model} does not support reference images (editing). Edit-capable options include ${lineup.defaults.edit} — confirm with the user before switching.`
      );
    }
    model = lineup.defaults.edit; // only auto-switch when the user never picked a model
    autoSwitched = true;
  }
  const outDir = args.output_dir ? path.resolve(args.output_dir) : path.join(process.cwd(), "images");

  const body = { model, prompt, response_format: "b64_json" };
  if (args.aspect_ratio) body.aspect_ratio = args.aspect_ratio;
  if (refsRaw.length) body.input_references = refsRaw.map(toReference);

  const res = await fetch(API_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey()}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    let detail = "";
    try {
      const err = await res.json();
      detail = err?.error?.message ? ` — ${err.error.message}` : "";
    } catch {}
    throw new Error(`Image generation failed (HTTP ${res.status})${detail}`);
  }

  const json = await res.json();
  const img = (json.data || []).find((d) => d.b64_json);
  if (!img) throw new Error("API returned no image data.");

  const filePath = nextFilePath(outDir);
  const buf = Buffer.from(img.b64_json, "base64");
  fs.writeFileSync(filePath, buf);

  // Low-res JPEG preview to keep the agent context small.
  const jimpImg = await Jimp.read(buf);
  const w = jimpImg.bitmap.width, h = jimpImg.bitmap.height;
  jimpImg.resize(512, Jimp.AUTO).quality(70);
  const previewBuf = await jimpImg.getBufferAsync(Jimp.MIME_JPEG);

  const cost = json.usage?.cost != null ? ` (~$${json.usage.cost.toFixed(3)})` : "";
  const note = autoSwitched
    ? ` (auto-selected: references require an edit-capable model — ask the user if they'd prefer to pin a model)`
    : "";
  const text =
    `Saved ${path.basename(filePath)} (${(buf.length / 1e6).toFixed(1)} MB, ${w}x${h}) to ${filePath}\n` +
    `Model: ${model}${note}${cost}. Full-resolution file is on disk — share the file name with the user.`;

  return {
    content: [
      { type: "text", text },
      { type: "image", data: previewBuf.toString("base64"), mimeType: "image/jpeg" },
    ],
  };
}

// ---- JSON-RPC over stdio ----
let buf = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (d) => (buf += d));
process.stdin.on("end", () => process.exit(0));

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + "\n");
}

async function handleMessage(line) {
  if (!line.trim()) return;
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    return;
  }
  const { id, method, params } = msg;

  if (method === "initialize") {
    send({
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: params?.protocolVersion || "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "goose-image-server", version: "0.2.0" },
        instructions:
          "Image generation via OpenRouter. Use generate_image; follow the reference/output rules in the tool description. If the user has not picked a model yet, call list_image_models and present the recommended lineup grouped by role. Always report the saved file name to the user.",
      },
    });
  } else if (method === "notifications/initialized" || method?.startsWith("notifications/")) {
    // no response for notifications
  } else if (method === "tools/list") {
    send({ jsonrpc: "2.0", id, result: { tools: TOOLS } });
  } else if (method === "tools/call") {
    try {
      const result =
        params?.name === "list_image_models"
          ? await listModels(params?.arguments || {})
          : await generateImage(params?.arguments || {});
      send({ jsonrpc: "2.0", id, result });
    } catch (e) {
      send({
        jsonrpc: "2.0",
        id,
        result: { content: [{ type: "text", text: `Error: ${e.message}` }], isError: true },
      });
    }
  } else if (method === "ping") {
    send({ jsonrpc: "2.0", id, result: {} });
  } else if (id != null) {
    send({ jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } });
  }
}

process.stdin.on("data", () => {
  let idx;
  while ((idx = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, idx);
    buf = buf.slice(idx + 1);
    handleMessage(line);
  }
});
