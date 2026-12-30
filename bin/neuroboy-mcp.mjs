#!/usr/bin/env node
/**
 * neuroboy-mcp — Zero-dependency stdio-to-Streamable-HTTP MCP bridge for NEUROBOY 9B.
 *
 * Bridges line-delimited JSON-RPC 2.0 on stdin/stdout to https://neuroboy.ai/mcp
 * for MCP clients that only support local stdio servers (e.g. Claude Desktop).
 *
 * Environment variables:
 *   NEUROBOY_API_KEY            Optional Bearer token (sent only to https://neuroboy.ai by default)
 *   NEUROBOY_MCP_URL            Optional endpoint override (default: https://neuroboy.ai/mcp)
 *   NEUROBOY_ALLOW_CUSTOM_AUTH  Set to "1" to allow sending NEUROBOY_API_KEY to a custom HTTPS URL
 */

import process from "node:process";

const VERSION = "0.6.13";
const DEFAULT_URL = "https://neuroboy.ai/mcp";
const DEFAULT_ORIGIN = new URL(DEFAULT_URL).origin;
const DEFAULT_TIMEOUT_MS = 90_000;
const MIN_TIMEOUT_MS = 1_000;
const MAX_TIMEOUT_MS = 300_000;
const MAX_LINE_BYTES = 4 * 1024 * 1024;
const MAX_CONCURRENCY = 16;
const MAX_QUEUE_LEN = 64;
const MAX_QUEUE_BYTES = 16 * 1024 * 1024;
const MAX_RESPONSE_BYTES = 16 * 1024 * 1024;
const MAX_SSE_EVENT_BYTES = 4 * 1024 * 1024;
const MAX_ERROR_BODY_BYTES = 4 * 1024;
const MAX_SESSION_ID_BYTES = 256;

function printHelp() {
  process.stderr.write(
    [
      `neuroboy-mcp v${VERSION} — Stdio MCP bridge for NEUROBOY 9B`,
      "",
      "Usage:",
      `  npx -y neuroboy-mcp@${VERSION} [--url <https://...>] [--timeout <ms>]`,
      "",
      "Environment:",
      "  NEUROBOY_API_KEY            Optional Bearer API key (free tier requires no key)",
      "  NEUROBOY_MCP_URL            Optional MCP endpoint URL (default: https://neuroboy.ai/mcp)",
      "  NEUROBOY_ALLOW_CUSTOM_AUTH  Set to 1 to forward NEUROBOY_API_KEY to a custom HTTPS endpoint",
      "",
      "Docs: https://neuroboy.ai/mcp-guide",
    ].join("\n") + "\n"
  );
}

function validateEndpointUrl(raw) {
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error("Invalid MCP endpoint URL");
  }
  if (parsed.username || parsed.password) {
    throw new Error("MCP endpoint URL must not contain embedded credentials");
  }
  if (parsed.hash) {
    throw new Error("MCP endpoint URL must not contain a fragment");
  }
  const isLocalhost =
    parsed.hostname === "localhost" ||
    parsed.hostname === "127.0.0.1" ||
    parsed.hostname === "[::1]";
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && isLocalhost)) {
    throw new Error("MCP endpoint URL must use https:// (or http://localhost for local dev)");
  }
  return parsed;
}

function parseArgs(argv) {
  let url = process.env.NEUROBOY_MCP_URL || DEFAULT_URL;
  let timeoutMs = DEFAULT_TIMEOUT_MS;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      printHelp();
      process.exit(0);
    }
    if (arg === "-v" || arg === "--version") {
      process.stdout.write(`${VERSION}\n`);
      process.exit(0);
    }
    if (arg === "--url") {
      const next = argv[++i];
      if (!next) throw new Error("--url requires a value");
      url = next;
      continue;
    }
    if (arg === "--timeout") {
      const rawTimeout = argv[++i];
      if (!rawTimeout || !/^\d+$/.test(rawTimeout)) {
        throw new Error("--timeout requires a positive integer in ms");
      }
      const next = Number(rawTimeout);
      timeoutMs = Math.min(MAX_TIMEOUT_MS, Math.max(MIN_TIMEOUT_MS, next));
      continue;
    }
    throw new Error("Unknown CLI argument (use --help for usage)");
  }

  const parsedUrl = validateEndpointUrl(url);
  const rawKey = (process.env.NEUROBOY_API_KEY || "").trim();
  if (rawKey && !/^[\x21-\x7e]{1,512}$/.test(rawKey)) {
    throw new Error("NEUROBOY_API_KEY contains invalid characters or exceeds length limit");
  }

  const isTrustedOrigin = parsedUrl.origin === DEFAULT_ORIGIN && parsedUrl.protocol === "https:";
  const allowCustom = process.env.NEUROBOY_ALLOW_CUSTOM_AUTH === "1" && parsedUrl.protocol === "https:";
  let apiKey = "";
  if (rawKey) {
    if (isTrustedOrigin || allowCustom) {
      apiKey = rawKey;
    } else {
      process.stderr.write(
        "[neuroboy-mcp] NEUROBOY_API_KEY withheld from non-default endpoint (set NEUROBOY_ALLOW_CUSTOM_AUTH=1 for custom HTTPS endpoints)\n"
      );
    }
  }

  return {
    endpoint: parsedUrl.toString(),
    timeoutMs,
    apiKey,
  };
}

function isValidId(id) {
  return (
    typeof id === "string" ||
    (typeof id === "number" && Number.isSafeInteger(id))
  );
}

function classifyMessage(msg) {
  if (!msg || typeof msg !== "object" || Array.isArray(msg) || msg.jsonrpc !== "2.0") {
    return { kind: "invalid" };
  }
  const hasMethod = typeof msg.method === "string" && msg.method.length > 0;
  const hasId = Object.prototype.hasOwnProperty.call(msg, "id") && msg.id !== undefined;
  const hasResult = Object.prototype.hasOwnProperty.call(msg, "result");
  const hasError = Object.prototype.hasOwnProperty.call(msg, "error");

  if (hasMethod) {
    if (hasResult || hasError) return { kind: "invalid" };
    if (!hasId) return { kind: "notification" };
    if (!isValidId(msg.id)) return { kind: "invalid" };
    return { kind: "request", id: msg.id };
  }

  if (hasId && isValidId(msg.id) && (hasResult !== hasError)) {
    if (hasError) {
      const e = msg.error;
      if (!e || typeof e !== "object" || !Number.isSafeInteger(e.code) || typeof e.message !== "string") {
        return { kind: "invalid" };
      }
    }
    return { kind: "response", id: msg.id };
  }

  return { kind: "invalid" };
}

let stdoutBroken = false;
let writeChain = Promise.resolve();

process.stdout.on("error", (err) => {
  if (err && err.code === "EPIPE") {
    stdoutBroken = true;
    return;
  }
  process.stderr.write("[neuroboy-mcp] stdout write error\n");
});

function writeJsonLine(obj) {
  if (stdoutBroken) return Promise.resolve();
  const payload = `${JSON.stringify(obj)}\n`;
  writeChain = writeChain.then(
    () =>
      new Promise((resolve) => {
        if (stdoutBroken) return resolve();
        const ok = process.stdout.write(payload);
        if (ok) return resolve();
        process.stdout.once("drain", resolve);
      })
  );
  return writeChain;
}

function emitError(id, code, message) {
  if (id === undefined) return;
  writeJsonLine({
    jsonrpc: "2.0",
    id,
    error: { code, message },
  });
}

async function* cappedBody(body, maxBytes) {
  if (!body) return;
  let total = 0;
  for await (const chunk of body) {
    total += chunk.byteLength;
    if (total > maxBytes) {
      try {
        await body.cancel();
      } catch {
        // ignore cancel error
      }
      const err = new Error("RESPONSE_TOO_LARGE");
      err.code = "RESPONSE_TOO_LARGE";
      throw err;
    }
    yield chunk;
  }
}

async function readBoundedText(response, maxBytes) {
  const chunks = [];
  for await (const chunk of cappedBody(response.body, maxBytes)) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function readSseStream(response, deliver) {
  const decoder = new TextDecoder("utf-8", { fatal: false });
  let buffer = "";
  let scanPos = 0;
  let dataLines = [];
  let eventBytes = 0;

  const flushEvent = () => {
    if (dataLines.length === 0) return false;
    const payload = dataLines.join("\n");
    dataLines = [];
    eventBytes = 0;
    const trimmed = payload.trim();
    if (!trimmed) return false;
    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      process.stderr.write("[neuroboy-mcp] Ignored non-JSON SSE event\n");
      return false;
    }
    return deliver(parsed);
  };

  for await (const chunk of cappedBody(response.body, MAX_RESPONSE_BYTES)) {
    buffer += decoder.decode(chunk, { stream: true });
    while (scanPos < buffer.length) {
      const nlIdx = buffer.indexOf("\n", scanPos);
      const crIdx = buffer.indexOf("\r", scanPos);
      let lineEnd = -1;
      let skipLen = 1;

      if (crIdx !== -1 && (nlIdx === -1 || crIdx < nlIdx)) {
        if (crIdx + 1 === buffer.length) {
          // Wait for next chunk to see if \r is followed by \n
          break;
        }
        lineEnd = crIdx;
        skipLen = buffer[crIdx + 1] === "\n" ? 2 : 1;
      } else if (nlIdx !== -1) {
        lineEnd = nlIdx;
        skipLen = 1;
      } else {
        if (Buffer.byteLength(buffer, "utf8") > MAX_SSE_EVENT_BYTES) {
          const err = new Error("SSE_EVENT_TOO_LARGE");
          err.code = "RESPONSE_TOO_LARGE";
          throw err;
        }
        scanPos = buffer.length;
        break;
      }

      const line = buffer.slice(0, lineEnd);
      buffer = buffer.slice(lineEnd + skipLen);
      scanPos = 0;

      if (line === "") {
        if (flushEvent()) {
          try {
            await response.body?.cancel();
          } catch {
            // ignore
          }
          return;
        }
      } else if (line.startsWith("data:")) {
        const raw = line.slice(5);
        const value = raw.startsWith(" ") ? raw.slice(1) : raw;
        eventBytes += Buffer.byteLength(value, "utf8") + 1;
        if (eventBytes > MAX_SSE_EVENT_BYTES) {
          const err = new Error("SSE_EVENT_TOO_LARGE");
          err.code = "RESPONSE_TOO_LARGE";
          throw err;
        }
        dataLines.push(value);
      } else if (line === "data") {
        dataLines.push("");
      }
    }
  }
  // Per WHATWG SSE spec, incomplete events without a trailing blank line are discarded at EOF.
}

let config;
try {
  config = parseArgs(process.argv.slice(2));
} catch (err) {
  process.stderr.write(`[neuroboy-mcp] ${err.message}\n`);
  process.exit(1);
}

let sessionId = null;
let protocolVersion = null;
let inFlight = 0;
let queuedBytes = 0;
const queue = [];
const activeControllers = new Map();
let stdinClosed = false;

async function maybeExit() {
  if (stdinClosed && inFlight === 0 && queue.length === 0) {
    await writeChain;
    process.exitCode = 0;
  }
}

async function forwardMessage(entry) {
  const { msg, meta, enqueuedAt } = entry;
  const isRequest = meta.kind === "request";
  const requestId = isRequest ? meta.id : undefined;
  let settled = false;

  const fail = (code, message) => {
    if (!isRequest || settled) return;
    settled = true;
    emitError(requestId, code, message);
  };

  const deliver = (upstreamMsg) => {
    if (!upstreamMsg || typeof upstreamMsg !== "object" || Array.isArray(upstreamMsg) || upstreamMsg.jsonrpc !== "2.0") {
      return settled;
    }
    if (typeof upstreamMsg.method === "string") {
      writeJsonLine(upstreamMsg);
      return settled;
    }
    const hasResult = Object.prototype.hasOwnProperty.call(upstreamMsg, "result");
    const hasError = Object.prototype.hasOwnProperty.call(upstreamMsg, "error");
    if (isRequest && !settled && upstreamMsg.id === requestId && (hasResult !== hasError)) {
      if (msg.method === "initialize" && hasResult && upstreamMsg.result && typeof upstreamMsg.result.protocolVersion === "string") {
        protocolVersion = upstreamMsg.result.protocolVersion;
      }
      settled = true;
      writeJsonLine(upstreamMsg);
    }
    return settled;
  };

  const elapsed = Date.now() - enqueuedAt;
  const remainingMs = config.timeoutMs - elapsed;
  if (remainingMs <= 0) {
    fail(-32000, `Upstream MCP request timed out after ${config.timeoutMs}ms`);
    return;
  }

  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
    "User-Agent": `neuroboy-mcp/${VERSION}`,
  };
  if (config.apiKey) {
    headers.Authorization = `Bearer ${config.apiKey}`;
  }
  if (sessionId) {
    headers["Mcp-Session-Id"] = sessionId;
  }
  if (protocolVersion) {
    headers["MCP-Protocol-Version"] = protocolVersion;
  }

  const controller = new AbortController();
  let timedOut = false;
  let cancelled = false;
  if (isRequest) {
    activeControllers.set(requestId, {
      abort: () => {
        cancelled = true;
        controller.abort();
      },
    });
  }
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, remainingMs);

  try {
    const res = await fetch(config.endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify(msg),
      redirect: "error",
      signal: controller.signal,
    });

    if (msg.method === "initialize" && res.ok) {
      const respSession = res.headers.get("mcp-session-id");
      if (respSession && /^[\x21-\x7e]{1,256}$/.test(respSession) && respSession.length <= MAX_SESSION_ID_BYTES) {
        sessionId = respSession;
      }
    }

    if (res.status === 404 && sessionId) {
      sessionId = null;
    }

    if (res.status === 202 || res.status === 204) {
      if (isRequest) {
        fail(-32603, `Upstream returned HTTP ${res.status} without a JSON-RPC response`);
      }
      return;
    }

    const rawCt = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();

    if (!res.ok) {
      if (rawCt === "application/json") {
        try {
          const text = (await readBoundedText(res, MAX_ERROR_BODY_BYTES)).trim();
          if (text) {
            const parsed = JSON.parse(text);
            if (deliver(parsed)) return;
          }
        } catch {
          // fall through to generic status error
        }
      } else {
        try {
          await res.body?.cancel();
        } catch {
          // ignore
        }
      }
      fail(-32000, `Upstream MCP HTTP ${res.status}`);
      return;
    }

    if (rawCt === "text/event-stream") {
      await readSseStream(res, deliver);
      if (isRequest && !settled) {
        fail(-32603, "Upstream SSE stream ended without a matching JSON-RPC response");
      }
      return;
    }

    if (rawCt !== "application/json") {
      try {
        await res.body?.cancel();
      } catch {
        // ignore
      }
      fail(-32603, `Unexpected upstream Content-Type: ${rawCt || "none"}`);
      return;
    }

    const text = (await readBoundedText(res, MAX_RESPONSE_BYTES)).trim();
    if (!text) {
      fail(-32603, "Upstream returned an empty response body");
      return;
    }
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      fail(-32603, "Invalid JSON received from upstream MCP server");
      return;
    }
    if (!deliver(parsed) && isRequest) {
      fail(-32603, "Upstream JSON-RPC response did not match request");
    }
  } catch (err) {
    if (cancelled) {
      fail(-32000, "Request cancelled by client");
    } else if (timedOut) {
      fail(-32000, `Upstream MCP request timed out after ${config.timeoutMs}ms`);
    } else if (err && err.code === "RESPONSE_TOO_LARGE") {
      fail(-32000, "Upstream MCP response exceeded maximum allowed size");
    } else {
      fail(-32000, "Upstream MCP transport error");
    }
  } finally {
    clearTimeout(timer);
    if (isRequest) {
      activeControllers.delete(requestId);
    }
    if (isRequest && !settled) {
      fail(-32603, "Upstream closed without a response");
    }
  }
}

function drainQueue() {
  while (inFlight < MAX_CONCURRENCY && queue.length > 0) {
    const entry = queue.shift();
    queuedBytes -= entry.byteLen;
    inFlight++;
    forwardMessage(entry)
      .catch(() => {
        process.stderr.write("[neuroboy-mcp] Unhandled bridge error\n");
      })
      .finally(() => {
        inFlight--;
        drainQueue();
        maybeExit();
      });
  }
}

function handleLine(rawLine, byteLen) {
  const trimmed = rawLine.trim();
  if (!trimmed) return;
  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    emitError(null, -32700, "Parse error");
    return;
  }

  const meta = classifyMessage(parsed);
  if (meta.kind === "invalid") {
    const errId = parsed && typeof parsed === "object" && !Array.isArray(parsed) && isValidId(parsed.id) ? parsed.id : null;
    emitError(errId, -32600, "Invalid Request");
    return;
  }

  if (meta.kind === "notification" && parsed.method === "notifications/cancelled") {
    const targetId = parsed.params && parsed.params.requestId;
    if (isValidId(targetId)) {
      const active = activeControllers.get(targetId);
      if (active) active.abort();
      const qIdx = queue.findIndex((e) => e.meta.kind === "request" && e.meta.id === targetId);
      if (qIdx !== -1) {
        const [removed] = queue.splice(qIdx, 1);
        queuedBytes -= removed.byteLen;
      }
    }
    return;
  }

  if (meta.kind === "request" && activeControllers.has(meta.id)) {
    emitError(meta.id, -32600, "Duplicate in-flight request ID");
    return;
  }

  if (queue.length >= MAX_QUEUE_LEN || queuedBytes + byteLen > MAX_QUEUE_BYTES) {
    if (meta.kind === "request") {
      emitError(meta.id, -32000, "Bridge queue full; retry shortly");
    }
    return;
  }

  queue.push({ msg: parsed, meta, byteLen, enqueuedAt: Date.now() });
  queuedBytes += byteLen;
  drainQueue();
}

async function runStdinLoop() {
  let parts = [];
  let size = 0;
  let oversized = false;

  const pushSlice = (buf) => {
    if (oversized || buf.length === 0) return;
    size += buf.length;
    if (size > MAX_LINE_BYTES) {
      oversized = true;
      parts = [];
      return;
    }
    parts.push(buf);
  };

  const endLine = () => {
    if (oversized) {
      emitError(null, -32600, "JSON-RPC message exceeds maximum allowed size");
    } else if (size > 0) {
      const text = Buffer.concat(parts).toString("utf8");
      handleLine(text, size);
    }
    parts = [];
    size = 0;
    oversized = false;
  };

  for await (const chunk of process.stdin) {
    let start = 0;
    let nl;
    while ((nl = chunk.indexOf(10, start)) !== -1) {
      pushSlice(chunk.subarray(start, nl));
      endLine();
      start = nl + 1;
    }
    pushSlice(chunk.subarray(start));
  }
  if (size > 0 || oversized) {
    endLine();
  }
  stdinClosed = true;
  await maybeExit();
}

process.on("SIGINT", () => {
  for (const c of activeControllers.values()) c.abort();
  stdinClosed = true;
  maybeExit();
});
process.on("SIGTERM", () => {
  for (const c of activeControllers.values()) c.abort();
  stdinClosed = true;
  maybeExit();
});

runStdinLoop().catch(() => {
  process.stderr.write("[neuroboy-mcp] Fatal stdin loop error\n");
  process.exitCode = 1;
});
