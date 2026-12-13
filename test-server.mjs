// test-server.mjs — drives image-server.mjs over stdio like an MCP client.
import { spawn } from "node:child_process";

const server = spawn("node", ["image-server.mjs"], { env: process.env });
let buf = "";
let nextId = 1;
const pending = new Map();

server.stdout.on("data", (d) => {
  buf += d.toString();
  let idx;
  while ((idx = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, idx).trim();
    buf = buf.slice(idx + 1);
    if (!line) continue;
    try {
      const msg = JSON.parse(line);
      if (msg.id && pending.has(msg.id)) {
        pending.get(msg.id)(msg);
        pending.delete(msg.id);
      }
    } catch {}
  }
});

function rpc(method, params) {
  const id = nextId++;
  return new Promise((res) => {
    pending.set(id, res);
    server.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
  });
}

const init = await rpc("initialize", {
  protocolVersion: "2025-06-18",
  capabilities: {},
  clientInfo: { name: "test", version: "0.0.1" },
});
console.log("SERVER:", init.result?.serverInfo?.name, "| instructions:", (init.result?.instructions || "").slice(0, 60));

server.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
const tools = await rpc("tools/list", {});
console.log("TOOLS:", tools.result?.tools?.map((t) => t.name));

const promptIdx = process.argv.indexOf("--prompt");
const refIdx = process.argv.indexOf("--ref");
const modelIdx = process.argv.indexOf("--model");
const listOnly = process.argv.includes("--list");
const badModel = process.argv.includes("--badmodel");

if (listOnly) {
  const call = await rpc("tools/call", { name: "list_image_models", arguments: {} });
  console.log("LIST RESULT:\n" + (call.result?.content?.[0]?.text || JSON.stringify(call)));
  server.kill();
  process.exit(0);
}

const outIdx = process.argv.indexOf("--out");
const args = { prompt: promptIdx > -1 ? process.argv[promptIdx + 1] : "a tiny rubber goose in a pilot helmet, flat vector style", output_dir: outIdx > -1 ? process.argv[outIdx + 1] : process.cwd() + "\\test-output" };
if (refIdx > -1) args.input_image = process.argv[refIdx + 1].split(",").map((s) => s.trim());
if (badModel) args.model = "i-made-this-up/gpt-9";
if (modelIdx > -1) args.model = process.argv[modelIdx + 1];

const call = await rpc("tools/call", { name: "generate_image", arguments: args });
const blocks = call.result?.content || [];
for (const b of blocks) {
  if (b.type === "text") console.log("TEXT:", b.text);
  if (b.type === "image") console.log("IMAGE preview:", b.mimeType, (b.data?.length || 0), "chars base64");
}
if (call.result?.isError) process.exitCode = 1;
server.kill();
process.exit(process.exitCode ?? 0);
