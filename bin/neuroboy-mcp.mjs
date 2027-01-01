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
 *   NEUROBOY_ALLOW_CUSTOM_AUTH  Set to "1" to allow sending NEUROBOY_API_KEY (and saving artifacts) from a custom endpoint
 *   NEUROBOY_SAVE_ARTIFACTS_DIR Optional directory to auto-save downloaded CAD artifacts (.step/.3mf/.stl)
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";

const VERSION = "0.6.16";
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
const MAX_ARTIFACT_BYTES = 10 * 1024 * 1024;
const ARTIFACT_TIMEOUT_MS = 30_000;
const MAX_ARTIFACTS_PER_RESPONSE = 16;
const MAX_CONCURRENT_ARTIFACT_DOWNLOADS = 3;
const MAX_ARTIFACT_QUEUE_LEN = 64;
const MAX_PENDING_TOOL_CALLS = MAX_CONCURRENCY;
const ARTIFACT_PATH_PREFIX = "/cad-artifacts/";
const ARTIFACT_FILENAME_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(step|3mf|stl)$/;

function printHelp() {
  process.stderr.write(
    [
      `neuroboy-mcp v${VERSION} — Stdio MCP bridge for NEUROBOY 9B`,
      "",
      "Usage:",
      `  npx -y neuroboy-mcp@${VERSION} [--url <https://...>] [--timeout <ms>] [--save-artifacts <dir>]`,
      "",
      "Environment:",
      "  NEUROBOY_API_KEY            Optional Bearer API key (free tier requires no key)",
      "  NEUROBOY_MCP_URL            Optional MCP endpoint URL (default: https://neuroboy.ai/mcp)",
      "  NEUROBOY_ALLOW_CUSTOM_AUTH  Set to 1 to forward NEUROBOY_API_KEY / artifacts for a custom endpoint",
      "  NEUROBOY_SAVE_ARTIFACTS_DIR Optional directory to auto-save CAD artifacts (.step, .3mf, .stl)",
      "",
      "Docs: https://neuroboy.ai/mcp-guide",
    ].join("\n") + "\n"
  );
}

function isLocalhostUrl(parsed) {
  return (
    parsed.hostname === "localhost" ||
    parsed.hostname === "127.0.0.1" ||
    parsed.hostname === "[::1]"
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
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && isLocalhostUrl(parsed))) {
    throw new Error("MCP endpoint URL must use https:// (or http://localhost for local dev)");
  }
  return parsed;
}

function parseArgs(argv) {
  let url = process.env.NEUROBOY_MCP_URL || DEFAULT_URL;
  let timeoutMs = DEFAULT_TIMEOUT_MS;
  let saveArtifactsDir = (process.env.NEUROBOY_SAVE_ARTIFACTS_DIR || "").trim();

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
    if (arg === "--save-artifacts") {
      const next = argv[++i];
      if (!next || !next.trim()) {
        throw new Error("--save-artifacts requires a directory path");
      }
      saveArtifactsDir = next.trim();
      continue;
    }
    throw new Error("Unknown CLI argument (use --help for usage)");
  }

  if (saveArtifactsDir && saveArtifactsDir.includes("\0")) {
    throw new Error("Artifact save directory path contains invalid NUL character");
  }

  const parsedUrl = validateEndpointUrl(url);
  const rawKey = (process.env.NEUROBOY_API_KEY || "").trim();
  if (rawKey && !/^[\x21-\x7e]{1,512}$/.test(rawKey)) {
    throw new Error("NEUROBOY_API_KEY contains invalid characters or exceeds length limit");
  }

  const isTrustedOrigin = parsedUrl.origin === DEFAULT_ORIGIN && parsedUrl.protocol === "https:";
  const allowCustomAuthEnv = process.env.NEUROBOY_ALLOW_CUSTOM_AUTH === "1";
  const allowCustom = allowCustomAuthEnv && parsedUrl.protocol === "https:";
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
    endpointOrigin: parsedUrl.origin,
    timeoutMs,
    apiKey,
    saveArtifactsDir: saveArtifactsDir ? path.resolve(saveArtifactsDir) : "",
    allowCustomArtifacts: allowCustomAuthEnv,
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

function parseTrustedArtifactUrl(rawUrl, cfg) {
  if (typeof rawUrl !== "string" || rawUrl.length === 0 || rawUrl.length > 512) {
    return null;
  }
  if (rawUrl.includes("..") || rawUrl.includes("\\")) {
    return null;
  }
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    return null;
  }
  const isDefaultTrusted =
    parsed.origin === DEFAULT_ORIGIN && parsed.protocol === "https:";
  const isCustomTrusted =
    cfg.allowCustomArtifacts &&
    parsed.origin === cfg.endpointOrigin &&
    (parsed.protocol === "https:" ||
      (parsed.protocol === "http:" && isLocalhostUrl(parsed)));
  if (!isDefaultTrusted && !isCustomTrusted) {
    return null;
  }
  if (!parsed.pathname.startsWith(ARTIFACT_PATH_PREFIX)) {
    return null;
  }
  const filename = parsed.pathname.slice(ARTIFACT_PATH_PREFIX.length);
  if (
    !filename ||
    filename.includes("/") ||
    filename.includes("\\") ||
    filename.startsWith(".") ||
    filename.includes("..") ||
    !ARTIFACT_FILENAME_RE.test(filename)
  ) {
    return null;
  }
  return {
    url: parsed.toString(),
    origin: parsed.origin,
    protocol: parsed.protocol,
    filename,
  };
}

function extractArtifactUrls(result, cfg) {
  const artifacts = result?.structuredContent?.artifacts;
  if (!Array.isArray(artifacts)) return [];
  const found = [];
  const seenUrls = new Set();

  for (const item of artifacts) {
    if (found.length >= MAX_ARTIFACTS_PER_RESPONSE) break;
    if (!item || typeof item !== "object") continue;
    const parsed = parseTrustedArtifactUrl(item.download_url, cfg);
    if (parsed && !seenUrls.has(parsed.url)) {
      seenUrls.add(parsed.url);
      found.push(parsed);
    }
  }
  return found;
}

const artifactDownloadQueue = [];
let inFlightArtifactDownloads = 0;
const activeArtifactControllers = new Set();

async function downloadAndSaveArtifact(artifact, cfg) {
  const controller = new AbortController();
  activeArtifactControllers.add(controller);
  const timeoutMs = Math.min(cfg.timeoutMs, ARTIFACT_TIMEOUT_MS);
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const headers = {
      "User-Agent": `neuroboy-mcp/${VERSION}`,
    };

    const res = await fetch(artifact.url, {
      method: "GET",
      headers,
      redirect: "error",
      signal: controller.signal,
    });

    if (!res.ok) {
      try {
        await res.body?.cancel();
      } catch {
        // ignore
      }
      process.stderr.write(
        `[neuroboy-mcp] Failed to download artifact ${artifact.filename}: HTTP ${res.status}\n`
      );
      return;
    }

    const contentLength = res.headers.get("content-length");
    if (contentLength !== null) {
      const parsedLen = Number(contentLength);
      if (Number.isFinite(parsedLen) && parsedLen > MAX_ARTIFACT_BYTES) {
        try {
          await res.body?.cancel();
        } catch {
          // ignore
        }
        process.stderr.write(
          `[neuroboy-mcp] Skipped artifact ${artifact.filename}: exceeds ${MAX_ARTIFACT_BYTES} byte limit\n`
        );
        return;
      }
    }

    const chunks = [];
    for await (const chunk of cappedBody(res.body, MAX_ARTIFACT_BYTES)) {
      chunks.push(chunk);
    }
    const data = Buffer.concat(chunks);

    await fs.promises.mkdir(cfg.saveArtifactsDir, { recursive: true });
    const realDir = await fs.promises.realpath(cfg.saveArtifactsDir);
    const targetPath = path.resolve(realDir, artifact.filename);
    if (
      path.dirname(targetPath) !== realDir ||
      !targetPath.startsWith(realDir + path.sep)
    ) {
      process.stderr.write(
        `[neuroboy-mcp] Rejected unsafe artifact path for ${artifact.filename}\n`
      );
      return;
    }

    try {
      const st = await fs.promises.lstat(targetPath);
      if (st.isSymbolicLink() || st.isDirectory()) {
        process.stderr.write(
          `[neuroboy-mcp] Refused to overwrite non-regular file: ${targetPath}\n`
        );
        return;
      }
    } catch (err) {
      if (!err || err.code !== "ENOENT") {
        throw err;
      }
    }

    const tmpName = `.neuroboy-tmp-${process.pid}-${crypto.randomBytes(8).toString("hex")}`;
    const tmpPath = path.join(realDir, tmpName);
    const openFlags =
      fs.constants.O_WRONLY |
      fs.constants.O_CREAT |
      fs.constants.O_EXCL |
      (fs.constants.O_NOFOLLOW || 0);

    let fh;
    try {
      fh = await fs.promises.open(tmpPath, openFlags, 0o644);
      await fh.writeFile(data);
      await fh.close();
      fh = null;
      const realTmp = await fs.promises.realpath(tmpPath);
      if (path.dirname(realTmp) !== realDir) {
        throw new Error("Temp file escaped target directory");
      }
      // Atomic publish without overwriting existing files
      try {
        await fs.promises.link(tmpPath, targetPath);
      } catch (linkErr) {
        if (linkErr && linkErr.code === "EEXIST") {
          process.stderr.write(`[neuroboy-mcp] Skipped existing artifact (not overwriting): ${targetPath}\n`);
          try { await fs.promises.unlink(tmpPath); } catch {}
          return;
        }
        throw linkErr;
      }
      try {
        await fs.promises.unlink(tmpPath);
      } catch {
        // ignore cleanup error after successful link
      }
    } catch (err) {
      if (fh) {
        try {
          await fh.close();
        } catch {
          // ignore
        }
      }
      try {
        await fs.promises.unlink(tmpPath);
      } catch {
        // ignore
      }
      throw err;
    }

    process.stderr.write(`[neuroboy-mcp] Saved artifact: ${targetPath}\n`);
  } catch (err) {
    const reason =
      err && err.code === "RESPONSE_TOO_LARGE"
        ? `exceeds ${MAX_ARTIFACT_BYTES} byte limit`
        : err && err.name === "AbortError"
          ? "download timed out"
          : "download error";
    process.stderr.write(
      `[neuroboy-mcp] Failed to save artifact ${artifact.filename}: ${reason}\n`
    );
  } finally {
    clearTimeout(timer);
    activeArtifactControllers.delete(controller);
  }
}

function drainArtifactQueue() {
  while (
    inFlightArtifactDownloads < MAX_CONCURRENT_ARTIFACT_DOWNLOADS &&
    artifactDownloadQueue.length > 0
  ) {
    const artifact = artifactDownloadQueue.shift();
    inFlightArtifactDownloads++;
    downloadAndSaveArtifact(artifact, config)
      .catch(() => {
        process.stderr.write("[neuroboy-mcp] Unhandled artifact download error\n");
      })
      .finally(() => {
        inFlightArtifactDownloads--;
        drainArtifactQueue();
        maybeExit();
      });
  }
}

function scheduleArtifactSaves(result) {
  if (!config.saveArtifactsDir || !result || typeof result !== "object") return;
  const artifacts = extractArtifactUrls(result, config);
  if (artifacts.length === 0) return;
  for (const artifact of artifacts) {
    if (artifactDownloadQueue.length >= MAX_ARTIFACT_QUEUE_LEN) {
      process.stderr.write(
        `[neuroboy-mcp] Artifact download queue full; skipped ${artifact.filename}\n`
      );
      break;
    }
    artifactDownloadQueue.push(artifact);
  }
  drainArtifactQueue();
}

let sessionId = null;
let protocolVersion = null;
let inFlight = 0;
let queuedBytes = 0;
const queue = [];
const activeControllers = new Map();
const pendingToolCalls = new Map();
let stdinClosed = false;

async function maybeExit() {
  if (
    stdinClosed &&
    inFlight === 0 &&
    queue.length === 0 &&
    inFlightArtifactDownloads === 0 &&
    artifactDownloadQueue.length === 0
  ) {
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
    const hasResult = Object.prototype.hasOwnProperty.call(upstreamMsg, "result");
    const hasError = Object.prototype.hasOwnProperty.call(upstreamMsg, "error");
    if (typeof upstreamMsg.method === "string" && upstreamMsg.method.length > 0 && !hasResult && !hasError) {
      writeJsonLine(upstreamMsg);
      return settled;
    }
    if (isRequest && !settled && upstreamMsg.id === requestId && (hasResult !== hasError)) {
      if (msg.method === "initialize" && hasResult && upstreamMsg.result && typeof upstreamMsg.result.protocolVersion === "string") {
        protocolVersion = upstreamMsg.result.protocolVersion;
      }
      settled = true;
      const calledTool = pendingToolCalls.get(requestId);
      pendingToolCalls.delete(requestId);
      writeJsonLine(upstreamMsg);
      if (
        calledTool === "cad_render_and_validate" &&
        hasResult &&
        upstreamMsg.result &&
        typeof upstreamMsg.result === "object"
      ) {
        scheduleArtifactSaves(upstreamMsg.result);
      }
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
    if (
      msg.method === "tools/call" &&
      typeof msg.params?.name === "string" &&
      pendingToolCalls.size < MAX_PENDING_TOOL_CALLS
    ) {
      pendingToolCalls.set(requestId, msg.params.name);
    }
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
      pendingToolCalls.delete(requestId);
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
  artifactDownloadQueue.length = 0;
  for (const c of activeControllers.values()) c.abort();
  for (const c of activeArtifactControllers) c.abort();
  stdinClosed = true;
  maybeExit();
});
process.on("SIGTERM", () => {
  artifactDownloadQueue.length = 0;
  for (const c of activeControllers.values()) c.abort();
  for (const c of activeArtifactControllers) c.abort();
  stdinClosed = true;
  maybeExit();
});

runStdinLoop().catch(() => {
  process.stderr.write("[neuroboy-mcp] Fatal stdin loop error\n");
  process.exitCode = 1;
});
