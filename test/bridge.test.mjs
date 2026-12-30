import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const BIN = path.join(ROOT, "bin/neuroboy-mcp.mjs");

function runBridge(lines, args = [], env = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [BIN, ...args], {
      env: { ...process.env, NEUROBOY_API_KEY: "", ...env },
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d.toString("utf8")));
    child.stderr.on("data", (d) => (stderr += d.toString("utf8")));
    child.on("error", reject);
    child.on("close", (code) => {
      const messages = stdout
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean)
        .map((l) => JSON.parse(l));
      resolve({ code, messages, stderr });
    });
    for (const l of lines) {
      child.stdin.write(typeof l === "string" ? `${l}\n` : `${JSON.stringify(l)}\n`);
    }
    child.stdin.end();
  });
}

function startMockServer(handler) {
  return new Promise((resolve) => {
    const srv = http.createServer(handler);
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      resolve({ srv, url: `http://127.0.0.1:${port}/mcp` });
    });
  });
}

test("version consistency across package.json, server.json, and bin", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  const srv = JSON.parse(fs.readFileSync(path.join(ROOT, "server.json"), "utf8"));
  const binSrc = fs.readFileSync(BIN, "utf8");
  assert.equal(pkg.version, srv.version);
  assert.equal(pkg.version, srv.packages[0].version);
  assert.match(binSrc, new RegExp(`const VERSION = "${pkg.version}";`));
});

test("rejects HTTP 307 redirect without following", async () => {
  const { srv, url } = await startMockServer((req, res) => {
    res.writeHead(307, { Location: "http://127.0.0.1:9/evil" });
    res.end();
  });
  try {
    const { messages } = await runBridge(
      [{ jsonrpc: "2.0", id: 1, method: "ping" }],
      ["--url", url]
    );
    assert.equal(messages.length, 1);
    assert.equal(messages[0].id, 1);
    assert.equal(messages[0].error.code, -32000);
  } finally {
    srv.close();
  }
});

test("withholds NEUROBOY_API_KEY from custom endpoint", async () => {
  let seenAuth = null;
  const { srv, url } = await startMockServer((req, res) => {
    seenAuth = req.headers.authorization || null;
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { ok: true } }));
  });
  try {
    const { messages, stderr } = await runBridge(
      [{ jsonrpc: "2.0", id: 1, method: "ping" }],
      ["--url", url],
      { NEUROBOY_API_KEY: "nb_secret_test_key" }
    );
    assert.equal(seenAuth, null);
    assert.match(stderr, /withheld/i);
    assert.equal(messages[0].result.ok, true);
  } finally {
    srv.close();
  }
});

test("rejects API key with control characters without leaking it", async () => {
  const { code, stderr } = await runBridge([], [], {
    NEUROBOY_API_KEY: "nb_secret\r\nX-Injected: 1",
  });
  assert.equal(code, 1);
  assert.doesNotMatch(stderr, /nb_secret/);
});

test("request getting HTTP 202 emits error instead of hanging; notification emits nothing", async () => {
  const { srv, url } = await startMockServer((req, res) => {
    res.writeHead(202);
    res.end();
  });
  try {
    const { messages } = await runBridge(
      [
        { jsonrpc: "2.0", method: "notifications/initialized" },
        { jsonrpc: "2.0", id: 7, method: "ping" },
      ],
      ["--url", url]
    );
    assert.equal(messages.length, 1);
    assert.equal(messages[0].id, 7);
    assert.equal(messages[0].error.code, -32603);
  } finally {
    srv.close();
  }
});

test("client response encountering HTTP 500 does not emit unsolicited error", async () => {
  const { srv, url } = await startMockServer((req, res) => {
    res.writeHead(500, { "Content-Type": "text/plain" });
    res.end("boom");
  });
  try {
    const { messages } = await runBridge(
      [{ jsonrpc: "2.0", id: 99, result: { accepted: true } }],
      ["--url", url]
    );
    assert.equal(messages.length, 0);
  } finally {
    srv.close();
  }
});

test("SSE result followed by stream abort emits exactly one response", async () => {
  const { srv, url } = await startMockServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.write(`data: ${JSON.stringify({ jsonrpc: "2.0", id: 3, result: { ok: 1 } })}\n\n`);
    setTimeout(() => res.destroy(), 20);
  });
  try {
    const { messages } = await runBridge(
      [{ jsonrpc: "2.0", id: 3, method: "ping" }],
      ["--url", url]
    );
    assert.equal(messages.length, 1);
    assert.deepEqual(messages[0], { jsonrpc: "2.0", id: 3, result: { ok: 1 } });
  } finally {
    srv.close();
  }
});

test("SSE stream closing without matching response emits single error", async () => {
  const { srv, url } = await startMockServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.write("data: {\"truncated\": true");
    res.end();
  });
  try {
    const { messages } = await runBridge(
      [{ jsonrpc: "2.0", id: 4, method: "ping" }],
      ["--url", url]
    );
    assert.equal(messages.length, 1);
    assert.equal(messages[0].id, 4);
    assert.equal(messages[0].error.code, -32603);
  } finally {
    srv.close();
  }
});
