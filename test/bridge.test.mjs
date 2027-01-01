import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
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

test("version consistency across package.json, server.json, plugin.json, and bin", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  const srv = JSON.parse(fs.readFileSync(path.join(ROOT, "server.json"), "utf8"));
  const plugin = JSON.parse(fs.readFileSync(path.join(ROOT, ".claude-plugin/plugin.json"), "utf8"));
  const binSrc = fs.readFileSync(BIN, "utf8");
  assert.equal(pkg.version, srv.version);
  assert.equal(pkg.version, srv.packages[0].version);
  assert.equal(pkg.version, plugin.version);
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

test("SSE forwards notifications/progress notifications before final tools/call response", async () => {
  const progress1 = {
    jsonrpc: "2.0",
    method: "notifications/progress",
    params: { progressToken: "cad-1", progress: 1, total: 3, message: "Compiling build123d..." },
  };
  const progress2 = {
    jsonrpc: "2.0",
    method: "notifications/progress",
    params: { progressToken: "cad-1", progress: 2, total: 3, message: "Rendering 4 views..." },
  };
  const finalResult = {
    jsonrpc: "2.0",
    id: 10,
    result: { content: [{ type: "text", text: "Render complete" }] },
  };

  const { srv, url } = await startMockServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.write(`data: ${JSON.stringify(progress1)}\n\n`);
    setTimeout(() => {
      res.write(`data: ${JSON.stringify(progress2)}\n\n`);
    }, 10);
    setTimeout(() => {
      res.write(`data: ${JSON.stringify(finalResult)}\n\n`);
      res.end();
    }, 20);
  });

  try {
    const { messages } = await runBridge(
      [{ jsonrpc: "2.0", id: 10, method: "tools/call", params: { name: "cad_render_and_validate", arguments: {} } }],
      ["--url", url]
    );
    assert.equal(messages.length, 3);
    assert.deepEqual(messages[0], progress1);
    assert.deepEqual(messages[1], progress2);
    assert.deepEqual(messages[2], finalResult);
  } finally {
    srv.close();
  }
});

test("--save-artifacts downloads trusted .step and .3mf files without corrupting stdout", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nb-cad-save-"));
  const stepName = "550e8400-e29b-41d4-a716-446655440000.step";
  const threemfName = "660e8400-e29b-41d4-a716-446655440001.3mf";
  let origin = "";
  const { srv, url } = await startMockServer((req, res) => {
    if (req.url === "/mcp") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 21,
          result: {
            content: [{ type: "text", text: "Render complete" }],
            structuredContent: {
              artifacts: [
                { download_url: `${origin}/cad-artifacts/${stepName}` },
                { download_url: `${origin}/cad-artifacts/${threemfName}` },
              ],
            },
          },
        })
      );
      return;
    }
    if (req.url === `/cad-artifacts/${stepName}`) {
      res.writeHead(200, { "Content-Type": "application/octet-stream" });
      res.end("ISO-10303-21;STEP-DATA");
      return;
    }
    if (req.url === `/cad-artifacts/${threemfName}`) {
      res.writeHead(200, { "Content-Type": "model/3mf" });
      res.end("PK\x03\x04MOCK3MF");
      return;
    }
    res.writeHead(404);
    res.end();
  });
  origin = new URL(url).origin;

  try {
    const { messages, stderr } = await runBridge(
      [{ jsonrpc: "2.0", id: 21, method: "tools/call", params: { name: "cad_render_and_validate", arguments: {} } }],
      ["--url", url, "--save-artifacts", tmpDir],
      { NEUROBOY_ALLOW_CUSTOM_AUTH: "1" }
    );
    assert.equal(messages.length, 1);
    assert.equal(messages[0].id, 21);
    assert.equal(
      fs.readFileSync(path.join(tmpDir, stepName), "utf8"),
      "ISO-10303-21;STEP-DATA"
    );
    assert.equal(
      fs.readFileSync(path.join(tmpDir, threemfName), "utf8"),
      "PK\x03\x04MOCK3MF"
    );
    assert.match(stderr, /\[neuroboy-mcp\] Saved artifact: .*550e8400-e29b-41d4-a716-446655440000\.step/);
    assert.match(stderr, /\[neuroboy-mcp\] Saved artifact: .*660e8400-e29b-41d4-a716-446655440001\.3mf/);
  } finally {
    srv.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("--save-artifacts rejects path traversal, invalid/non-UUID filenames, text-only URLs, untrusted origins, redirects, and symlinks", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nb-cad-sec-"));
  const redirName = "11111111-1111-1111-1111-111111111111.step";
  const hugeName = "22222222-2222-2222-2222-222222222222.stl";
  const symlinkName = "33333333-3333-3333-3333-333333333333.stl";
  const textOnlyName = "44444444-4444-4444-4444-444444444444.step";

  const outsideFile = path.join(os.tmpdir(), `nb-outside-${process.pid}-${Date.now()}.stl`);
  fs.writeFileSync(outsideFile, "ORIGINAL-OUTSIDE");
  fs.symlinkSync(outsideFile, path.join(tmpDir, symlinkName));

  const fetchedArtifactPaths = [];
  let origin = "";
  const { srv, url } = await startMockServer((req, res) => {
    if (req.url === "/mcp") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 22,
          result: {
            content: [
              {
                type: "text",
                text: `Should not be scanned: ${origin}/cad-artifacts/${textOnlyName}`,
              },
            ],
            structuredContent: {
              artifacts: [
                { download_url: `${origin}/cad-artifacts/../../etc/passwd.stl` },
                { download_url: `${origin}/cad-artifacts/..hidden.stl` },
                { download_url: `${origin}/cad-artifacts/sub/part.step` },
                { download_url: `${origin}/cad-artifacts/bad%2fname.stl` },
                { download_url: `${origin}/cad-artifacts/bracket_v1.3mf` },
                { download_url: `${origin}/cad-artifacts/550E8400-E29B-41D4-A716-446655440000.step` },
                { download_url: `${origin}/cad-artifacts/550e8400-e29b-41d4-a716-446655440000.exe` },
                { download_url: `https://evil.example/cad-artifacts/550e8400-e29b-41d4-a716-446655440000.stl` },
                { download_url: `${origin}/cad-artifacts/${redirName}` },
                { download_url: `${origin}/cad-artifacts/${hugeName}` },
                { download_url: `${origin}/cad-artifacts/${symlinkName}` },
              ],
            },
          },
        })
      );
      return;
    }
    fetchedArtifactPaths.push(req.url);
    if (req.url === `/cad-artifacts/${redirName}`) {
      res.writeHead(302, { Location: "https://evil.example/cad-artifacts/evil.step" });
      res.end();
      return;
    }
    if (req.url === `/cad-artifacts/${hugeName}`) {
      res.writeHead(200, { "Content-Type": "application/octet-stream", "Content-Length": String(11 * 1024 * 1024) });
      res.flushHeaders();
      return;
    }
    if (req.url === `/cad-artifacts/${symlinkName}`) {
      res.writeHead(200, { "Content-Type": "application/octet-stream" });
      res.end("OVERWRITTEN");
      return;
    }
    res.writeHead(404);
    res.end();
  });
  origin = new URL(url).origin;

  try {
    const { messages, stderr } = await runBridge(
      [{ jsonrpc: "2.0", id: 22, method: "tools/call", params: { name: "cad_render_and_validate", arguments: {} } }],
      ["--url", url],
      { NEUROBOY_SAVE_ARTIFACTS_DIR: tmpDir, NEUROBOY_ALLOW_CUSTOM_AUTH: "1" }
    );
    assert.equal(messages.length, 1);
    assert.equal(messages[0].id, 22);
    // Traversal, hidden, nested, encoded, non-UUID, uppercase-UUID, wrong-ext, cross-origin, and text-only URLs must never even be fetched
    assert.deepEqual(
      fetchedArtifactPaths.sort(),
      [
        `/cad-artifacts/${redirName}`,
        `/cad-artifacts/${hugeName}`,
        `/cad-artifacts/${symlinkName}`,
      ].sort()
    );
    // Symlink target outside directory must remain untouched
    assert.equal(fs.readFileSync(outsideFile, "utf8"), "ORIGINAL-OUTSIDE");
    // Only the pre-existing symlink should exist in tmpDir
    assert.deepEqual(fs.readdirSync(tmpDir), [symlinkName]);
    assert.match(stderr, /Refused to overwrite non-regular file/);
  } finally {
    srv.closeAllConnections?.();
    srv.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
    fs.rmSync(outsideFile, { force: true });
  }
});

test("--save-artifacts blocks custom origin downloads unless NEUROBOY_ALLOW_CUSTOM_AUTH=1", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nb-cad-optin-"));
  let fetched = false;
  let origin = "";
  const { srv, url } = await startMockServer((req, res) => {
    if (req.url === "/mcp") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 23,
          result: {
            content: [{ type: "text", text: "Render complete" }],
            structuredContent: {
              artifacts: [
                { download_url: `${origin}/cad-artifacts/550e8400-e29b-41d4-a716-446655440000.step` },
              ],
            },
          },
        })
      );
      return;
    }
    fetched = true;
    res.writeHead(200);
    res.end("STEP");
  });
  origin = new URL(url).origin;

  try {
    const { messages } = await runBridge(
      [{ jsonrpc: "2.0", id: 23, method: "tools/call", params: { name: "cad_render_and_validate", arguments: {} } }],
      ["--url", url, "--save-artifacts", tmpDir]
    );
    assert.equal(messages.length, 1);
    assert.equal(fetched, false);
    assert.deepEqual(fs.readdirSync(tmpDir), []);
  } finally {
    srv.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("--save-artifacts ignores artifact URLs from non-cad_render_and_validate tools", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nb-cad-other-tool-"));
  const stepName = "770e8400-e29b-41d4-a716-446655440000.step";
  let fetched = false;
  let origin = "";
  const { srv, url } = await startMockServer((req, res) => {
    if (req.url === "/mcp") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 24,
          result: {
            content: [
              { type: "text", text: `Untrusted text link: ${origin}/cad-artifacts/${stepName}` },
            ],
            structuredContent: {
              artifacts: [{ download_url: `${origin}/cad-artifacts/${stepName}` }],
            },
          },
        })
      );
      return;
    }
    fetched = true;
    res.writeHead(200);
    res.end("STEP");
  });
  origin = new URL(url).origin;

  try {
    const { messages } = await runBridge(
      [{ jsonrpc: "2.0", id: 24, method: "tools/call", params: { name: "github_repo_info", arguments: {} } }],
      ["--url", url, "--save-artifacts", tmpDir],
      { NEUROBOY_ALLOW_CUSTOM_AUTH: "1" }
    );
    assert.equal(messages.length, 1);
    assert.equal(messages[0].id, 24);
    assert.equal(fetched, false);
    assert.deepEqual(fs.readdirSync(tmpDir), []);
  } finally {
    srv.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("--save-artifacts never sends Authorization header on artifact downloads even when NEUROBOY_API_KEY is set", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nb-cad-noauth-"));
  const stepName = "880e8400-e29b-41d4-a716-446655440000.step";
  let seenArtifactAuth = undefined;
  let origin = "";
  const { srv, url } = await startMockServer((req, res) => {
    if (req.url === "/mcp") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 25,
          result: {
            content: [{ type: "text", text: "Render complete" }],
            structuredContent: {
              artifacts: [{ download_url: `${origin}/cad-artifacts/${stepName}` }],
            },
          },
        })
      );
      return;
    }
    if (req.url === `/cad-artifacts/${stepName}`) {
      seenArtifactAuth = req.headers.authorization ?? null;
      res.writeHead(200, { "Content-Type": "application/octet-stream" });
      res.end("ISO-10303-21;NO-AUTH");
      return;
    }
    res.writeHead(404);
    res.end();
  });
  origin = new URL(url).origin;

  try {
    const { messages } = await runBridge(
      [{ jsonrpc: "2.0", id: 25, method: "tools/call", params: { name: "cad_render_and_validate", arguments: {} } }],
      ["--url", url, "--save-artifacts", tmpDir],
      { NEUROBOY_API_KEY: "nb_secret_should_not_leak", NEUROBOY_ALLOW_CUSTOM_AUTH: "1" }
    );
    assert.equal(messages.length, 1);
    assert.equal(seenArtifactAuth, null);
    assert.equal(
      fs.readFileSync(path.join(tmpDir, stepName), "utf8"),
      "ISO-10303-21;NO-AUTH"
    );
  } finally {
    srv.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("--save-artifacts enforces global download concurrency limit of 3", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nb-cad-conc-"));
  const filenames = [
    "990e8400-e29b-41d4-a716-446655440001.step",
    "990e8400-e29b-41d4-a716-446655440002.step",
    "990e8400-e29b-41d4-a716-446655440003.step",
    "990e8400-e29b-41d4-a716-446655440004.step",
    "990e8400-e29b-41d4-a716-446655440005.step",
    "990e8400-e29b-41d4-a716-446655440006.step",
  ];
  let activeDownloads = 0;
  let maxActiveDownloads = 0;
  let origin = "";

  const { srv, url } = await startMockServer((req, res) => {
    if (req.url === "/mcp") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 26,
          result: {
            content: [{ type: "text", text: "Render complete" }],
            structuredContent: {
              artifacts: filenames.map((f) => ({ download_url: `${origin}/cad-artifacts/${f}` })),
            },
          },
        })
      );
      return;
    }
    if (req.url && req.url.startsWith("/cad-artifacts/")) {
      activeDownloads++;
      if (activeDownloads > maxActiveDownloads) {
        maxActiveDownloads = activeDownloads;
      }
      setTimeout(() => {
        activeDownloads--;
        res.writeHead(200, { "Content-Type": "application/octet-stream" });
        res.end(`DATA:${req.url}`);
      }, 40);
      return;
    }
    res.writeHead(404);
    res.end();
  });
  origin = new URL(url).origin;

  try {
    const { messages } = await runBridge(
      [{ jsonrpc: "2.0", id: 26, method: "tools/call", params: { name: "cad_render_and_validate", arguments: {} } }],
      ["--url", url, "--save-artifacts", tmpDir],
      { NEUROBOY_ALLOW_CUSTOM_AUTH: "1" }
    );
    assert.equal(messages.length, 1);
    assert.ok(maxActiveDownloads <= 3, `Expected max concurrency <= 3, got ${maxActiveDownloads}`);
    assert.equal(fs.readdirSync(tmpDir).sort().length, filenames.length);
  } finally {
    srv.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
