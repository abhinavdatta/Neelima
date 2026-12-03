#!/usr/bin/env node
// Local dummy provider API.
//
// Purpose: exercise the real "Test connection" and chat request paths without
// a paid provider key. It speaks the OpenAI-compatible shape Neelima already
// sends, so the Rust core performs its normal HTTPS-less request build, auth
// header, stream decode and error mapping against it.
//
//   node scripts/mock-api-server.mjs            # 127.0.0.1:8787
//   node scripts/mock-api-server.mjs --port 9000
//   MOCK_API_KEY=sk-something-long node scripts/mock-api-server.mjs
//
// Then add a Custom API provider in Settings → Providers → API providers:
//   Base URL  http://127.0.0.1:8787/v1
//   API key   sk-neelima-dummy-key
//
// Plain HTTP on loopback is accepted by the Rust core only in a debug build,
// and only for a loopback host (see `dev_loopback_endpoint` in
// src-tauri/src/api_providers.rs). A release build still refuses anything that
// is not HTTPS on a public host, so this server cannot be reached by a shipped
// app by accident.
import http from "node:http";

const DEFAULT_KEY = "sk-neelima-dummy-key";
const KEY = process.env.MOCK_API_KEY?.trim() || DEFAULT_KEY;
const portArg = process.argv.indexOf("--port");
const PORT = Number(portArg > -1 ? process.argv[portArg + 1] : process.env.MOCK_API_PORT) || 8787;
const HOST = "127.0.0.1";
const MODELS = ["neelima-dummy-mini", "neelima-dummy-large"];

const REPLY =
  "This is the local dummy API replying. No request left this machine, and no provider key was used. " +
  "If you can read this in the transcript, the endpoint, key, streaming and decoding path all work.";

function send(res, status, body, headers = {}) {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  res.writeHead(status, {
    "content-type": typeof body === "string" ? "text/plain; charset=utf-8" : "application/json",
    "content-length": Buffer.byteLength(text),
    ...headers,
  });
  res.end(text);
}

function unauthorized(res) {
  send(res, 401, {
    error: {
      message: "Incorrect API key provided. Use the key printed by scripts/mock-api-server.mjs.",
      type: "invalid_request_error",
      code: "invalid_api_key",
    },
  });
}

function authorized(req) {
  const header = String(req.headers.authorization || "");
  const [, token] = header.split(/\s+/, 2);
  return header.toLowerCase().startsWith("bearer ") && token === KEY;
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 512 * 1024) {
        reject(new Error("request body too large"));
        req.destroy();
      }
    });
    req.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        reject(new Error("request body was not JSON"));
      }
    });
    req.on("error", reject);
  });
}

function lastUserText(messages) {
  if (!Array.isArray(messages)) return "";
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i]?.role === "user" && typeof messages[i].content === "string") {
      return messages[i].content;
    }
  }
  return "";
}

async function streamChat(req, res) {
  const body = await readJson(req);
  const model = typeof body.model === "string" && body.model ? body.model : MODELS[0];
  const prompt = lastUserText(body.messages).slice(0, 160);
  const text = prompt ? `${REPLY}\n\nYou said: ${prompt}` : REPLY;

  res.writeHead(200, {
    "content-type": "text/event-stream; charset=utf-8",
    "cache-control": "no-store",
    connection: "keep-alive",
  });
  const id = `chatcmpl-dummy-${Date.now()}`;
  const sendChunk = (delta) =>
    res.write(
      `data: ${JSON.stringify({
        id,
        object: "chat.completion.chunk",
        model,
        choices: [{ index: 0, delta, finish_reason: null }],
      })}\n\n`,
    );

  sendChunk({ role: "assistant" });
  // Word-sized deltas so the decoder is exercised across chunk boundaries.
  for (const word of text.split(/(\s+)/)) {
    if (!word) continue;
    sendChunk({ content: word });
    await new Promise((resolve) => setTimeout(resolve, 12));
  }
  res.write(
    `data: ${JSON.stringify({
      id,
      object: "chat.completion.chunk",
      model,
      choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
    })}\n\n`,
  );
  res.write("data: [DONE]\n\n");
  res.end();
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://${HOST}:${PORT}`);
  const path = url.pathname.replace(/\/+$/, "") || "/";

  if (path === "/health") {
    send(res, 200, { ok: true, models: MODELS });
    return;
  }
  if (!path.startsWith("/v1/")) {
    send(res, 404, { error: { message: `No route for ${req.method} ${path}` } });
    return;
  }
  if (!authorized(req)) {
    unauthorized(res);
    return;
  }
  if (path === "/v1/models" && req.method === "GET") {
    send(res, 200, {
      object: "list",
      data: MODELS.map((id) => ({ id, object: "model", owned_by: "neelima-mock" })),
    });
    return;
  }
  if (path === "/v1/chat/completions" && req.method === "POST") {
    try {
      await streamChat(req, res);
    } catch (error) {
      if (!res.headersSent) send(res, 400, { error: { message: String(error) } });
      else res.end();
    }
    return;
  }
  send(res, 404, { error: { message: `No route for ${req.method} ${path}` } });
});

server.listen(PORT, HOST, () => {
  console.log(`Neelima dummy API listening on http://${HOST}:${PORT}`);
  console.log(`  Base URL  http://${HOST}:${PORT}/v1`);
  console.log(`  API key   ${KEY}`);
  console.log(`  Models    ${MODELS.join(", ")}`);
  console.log("  Stop with Ctrl+C.");
});

server.on("error", (error) => {
  if (error.code === "EADDRINUSE") {
    console.error(`Port ${PORT} is already in use. Start with --port <n> to pick another one.`);
    process.exit(1);
  }
  throw error;
});
