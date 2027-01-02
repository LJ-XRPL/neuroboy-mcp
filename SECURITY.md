# Security Policy

## Supported Versions

Security fixes are released on the latest `0.6.x` release of `neuroboy-mcp`:

| Version | Supported |
| :--- | :---: |
| Latest `0.6.x` release | Yes |
| Older releases | No — please upgrade to the latest release |

> **Note for `npx` users:** If your MCP client config pins a specific version (for example, `npx -y neuroboy-mcp@0.6.17`), update the pinned version when upgrading to receive security fixes.

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

Instead, report vulnerabilities through one of the following private channels:

1. **GitHub Security Advisories (preferred):**
   [https://github.com/neuroboy-ai/neuroboy-mcp/security/advisories/new](https://github.com/neuroboy-ai/neuroboy-mcp/security/advisories/new)
2. **Email:** `luke@neuroboy.ai` with `[SECURITY] neuroboy-mcp` in the subject line.

### What to Include

- Affected component (`bin/neuroboy-mcp.mjs`, `server.json`, `Dockerfile`, CI workflow, or remote endpoint `https://neuroboy.ai/mcp`)
- Version or commit SHA
- Minimal reproduction steps or proof-of-concept
- Potential security impact and any suggested remediation

### Response Targets

- **Initial acknowledgment:** within 48 hours
- **Triage & severity assessment:** within 5 business days
- **Remediation & coordinated disclosure:** critical and high-severity issues are prioritized for an expedited patch release on npm (`neuroboy-mcp`) and GitHub Releases; please allow reasonable time for a fix before public disclosure.

## Security Model & Scope

### In Scope

- **`neuroboy-mcp` stdio-to-HTTP bridge (`bin/neuroboy-mcp.mjs`):**
  - Zero runtime npm dependencies (Node.js `>= 20` built-ins only).
  - Enforces `https://` endpoints (`http://` is permitted only for `localhost`, `127.0.0.1`, or `[::1]` local development), rejects populated embedded URL credentials and fragments, and disables HTTP redirects (`redirect: "error"`).
  - Withholds `NEUROBOY_API_KEY` from non-default origins unless `NEUROBOY_ALLOW_CUSTOM_AUTH=1` is explicitly set with an `https://` endpoint.
  - Enforces bounded input, request, response, and download limits: 4 MiB max stdin line, 16 concurrent upstream requests, 64 queued requests / 16 MiB queued bytes, 16 MiB max upstream HTTP/SSE response body, 4 MiB max SSE event payload, and 1s–300s request timeout clamping.
  - Opt-in local CAD artifact auto-save (`--save-artifacts <dir>` / `NEUROBOY_SAVE_ARTIFACTS_DIR`):
    - Restricts downloads by default to the `https://neuroboy.ai` origin under `/cad-artifacts/`. Setting `NEUROBOY_ALLOW_CUSTOM_AUTH=1` also permits artifact downloads from the configured custom endpoint's origin (including `http://` loopback endpoints) in addition to forwarding `NEUROBOY_API_KEY` over `https://`; enable this flag only for endpoints you trust.
    - Only downloads UUID-named `.step`, `.3mf`, or `.stl` files returned in `structuredContent.artifacts` of `cad_render_and_validate` tool responses, without forwarding `Authorization` headers, with `redirect: "error"`, a 10 MiB per-file limit, 3 concurrent downloads / 64 queued downloads, `realpath` directory containment checks, `O_CREAT | O_EXCL` (`O_NOFOLLOW` where supported by the platform) temporary writes, and non-overwriting atomic `link()` publication.
    - Always point `--save-artifacts` at a dedicated, user-controlled private output directory, and treat downloaded CAD artifacts as untrusted files.
- **Container & Registry Metadata (`Dockerfile`, `server.json`, `glama.json`, `smithery.yaml`, `.github/workflows/publish-registries.yml`):**
  - Non-root Node 22 container image, commit-pinned GitHub Actions, and a SHA-256-verified `mcp-publisher` release binary.
- **Remote MCP Endpoints:**
  - `https://neuroboy.ai/mcp` (no authentication required for free-tier specialists and 3D CAD MCP tools; also accepts an optional Bearer API key for Pro access).
  - `https://neuroboy.ai/mcp/pro` (OAuth-authenticated Streamable HTTP for Pro specialist cartridges).
  - Neither `neuroboy-mcp` nor the remote MCP endpoints custody private keys or sign blockchain/financial transactions.

### Rules of Engagement for Live Endpoint Testing

When testing live `neuroboy.ai` endpoints, please follow good-faith security research practices:

- Test only against your own accounts, sessions, and data.
- Stop and report immediately upon the first evidence of a sandbox escape, unauthorized access, or unintended data exposure.
- Do not attempt persistence, lateral movement, data exfiltration, or service disruption.

We will not pursue legal action for good-faith security research that follows these rules and reports findings privately through the channels above.

### Out of Scope

- Model hallucinations or inaccurate specialist answers that do not constitute a security vulnerability
- Volumetric denial-of-service / stress testing against `neuroboy.ai`
- Third-party MCP client vulnerabilities (Claude Desktop, Claude Code, Cursor, VS Code, Codex, etc.)
