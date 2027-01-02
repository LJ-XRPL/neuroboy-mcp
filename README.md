# NEUROBOY MCP — 32 Verified Vertical Tools & 7 Specialist AI Cartridges for Any Agent Harness

<p align="center">
  <b>English</b> · <a href="README_JA.md">日本語</a> · <a href="README_ZH.md">简体中文</a>
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/neuroboy-ai/neuroboy-mcp/main/assets/neuroboy-mcp-hero.jpg" alt="NEUROBOY 9B MCP — Verified Vertical MCP Server for Any AI Harness" width="100%" />
</p>

<p align="center">
  <a href="https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=NEUROBOY%209B&connectorUrl=https%3A%2F%2Fneuroboy.ai%2Fmcp"><img src="https://img.shields.io/badge/Add%20to-Claude-D97757?style=for-the-badge&logo=claude&logoColor=white" alt="Add to Claude" /></a>
  <a href="https://cursor.com/en/install-mcp?name=neuroboy&config=eyJ1cmwiOiJodHRwczovL25ldXJvYm95LmFpL21jcCJ9"><img src="https://img.shields.io/badge/Add%20to-Cursor-000000?style=for-the-badge" alt="Add to Cursor" /></a>
  <a href="https://vscode.dev/redirect?url=vscode%3Amcp%2Finstall%3F%257B%2522name%2522%253A%2522neuroboy%2522%252C%2522type%2522%253A%2522http%2522%252C%2522url%2522%253A%2522https%253A%252F%252Fneuroboy.ai%252Fmcp%2522%257D"><img src="https://img.shields.io/badge/Add%20to-VS%20Code-007ACC?style=for-the-badge" alt="Add to VS Code" /></a>
  <a href="https://www.npmjs.com/package/neuroboy-mcp"><img src="https://img.shields.io/npm/v/neuroboy-mcp?style=for-the-badge&color=10b981" alt="npm" /></a>
</p>

<p align="center">
  <a href="https://neuroboy.ai/?utm_source=github"><img src="https://img.shields.io/badge/Try%20Live%20(Free%2C%20No%20Signup)-neuroboy.ai-f0b310?style=for-the-badge" alt="Try Live" /></a>
  <a href="https://neuroboy.ai/mcp-guide?utm_source=github"><img src="https://img.shields.io/badge/MCP%20Endpoint-Streamable%20HTTP-10b981?style=for-the-badge" alt="MCP" /></a>
  <a href="https://neuroboy.ai/benchmarks?utm_source=github"><img src="https://img.shields.io/badge/H100%20Benchmarks-Base%20vs%20v4-8b5cf6?style=for-the-badge" alt="Benchmarks" /></a>
  <a href="https://www.tensorblock.co/mcp/servers/github-lj-xrpl-neuroboy-mcp-6a96b6ff"><img src="https://mcp-index.tensorblock.co/v1/servers/github-lj-xrpl-neuroboy-mcp-6a96b6ff/badge.svg" alt="Indexed on TensorBlock MCP Index" /></a>
</p>

**NEUROBOY 9B** pairs a single Qwen3.5-9B core with **zero-install 3D CAD MCP tools** (`build123d` / `CadQuery` / `OpenSCAD` with 4-angle visual feedback & STEP/3MF export), **live edge-cached MCP data tools**, and **7 hot-swappable 29.6 MB specialist cartridges** (`5 ms` swap, **32K default context**) over **Streamable HTTP MCP**, **OpenAI `/v1`**, and **Anthropic `/v1/messages`**.

Keep Claude Code, Cursor, or Codex in charge of your workspace—and call zero-install parametric 3D CAD rendering, verified multi-step domain math, live SEC filings, Hyperliquid HIP-3 perps, XRPL protocol state, or Rust security auditing directly from your editor.

---

## 10-Second Setup (Any Agent Harness)

<p align="center">
  <img src="https://raw.githubusercontent.com/neuroboy-ai/neuroboy-mcp/main/assets/neuroboy-mcp-demo.gif" alt="NEUROBOY 9B MCP Setup & H100 Benchmark Demo" width="100%" />
</p>

| Harness / Client | One-Line Setup |
| :--- | :--- |
| **Any Streamable HTTP MCP Client** | `https://neuroboy.ai/mcp` (MCP `2025-03-26` · `/.well-known/mcp.json`) |
| **Codex CLI** | `codex mcp add neuroboy --url https://neuroboy.ai/mcp` |
| **Claude Code** | `claude mcp add --transport http neuroboy https://neuroboy.ai/mcp` |
| **Cursor / Windsurf / Cline** | Add `{"mcpServers":{"neuroboy":{"url":"https://neuroboy.ai/mcp"}}}` to `mcp.json` |
| **VS Code / Copilot** | Add `{"servers":{"neuroboy":{"type":"http","url":"https://neuroboy.ai/mcp"}}}` to `.vscode/mcp.json` |
| **Claude Desktop / Stdio Clients** | `npx -y neuroboy-mcp@0.6.17` |

### Claude Code (1 command, zero install)
```bash
claude mcp add --transport http neuroboy https://neuroboy.ai/mcp
```

### Claude Desktop / Stdio Clients (`npx`, zero dependencies)
```json
{
  "mcpServers": {
    "neuroboy": {
      "command": "npx",
      "args": ["-y", "neuroboy-mcp@0.6.17", "--save-artifacts", "/path/to/cad-exports"]
    }
  }
}
```
*(Optional: omit `--save-artifacts <dir>` if you don't need automatic local `.step`/`.3mf`/`.stl` downloads, or set `NEUROBOY_SAVE_ARTIFACTS_DIR` in `env`. Set `NEUROBOY_API_KEY` in `env` for Pro cartridges; the free tier and 3D CAD tools work with no key. Forwards JSON-RPC 2.0 and SSE `notifications/progress` over HTTPS to `https://neuroboy.ai/mcp`.)*

### Cursor (`.cursor/mcp.json`)
```json
{
  "mcpServers": {
    "neuroboy": {
      "url": "https://neuroboy.ai/mcp"
    }
  }
}
```

### VS Code / Copilot (`.vscode/mcp.json`)
```json
{
  "servers": {
    "neuroboy": {
      "type": "http",
      "url": "https://neuroboy.ai/mcp"
    }
  }
}
```

### OpenAI SDK (32K context)
```python
from openai import OpenAI

client = OpenAI(base_url="https://neuroboy.ai/v1", api_key="YOUR_KEY")
resp = client.chat.completions.create(
    model="neuroboy/dev-02",
    messages=[{"role": "user", "content": "Audit this Rust unsafe FFI wrapper for UB..."}],
)
print(resp.choices[0].message.content)
```

### Anthropic SDK (`/v1/messages`)
```bash
ANTHROPIC_BASE_URL=https://neuroboy.ai ANTHROPIC_API_KEY=YOUR_KEY claude --model neuroboy/dev-02
```

---

## Zero-Install 3D CAD MCP Tools

Build parametric **`build123d`**, **`CadQuery`**, and **`OpenSCAD`** parts with **4-angle visual feedback**, printability checks, and **STEP / 3MF / STL export** directly inside Claude Code, Cursor, and Claude Desktop—no local Python CAD environment required:

| Tool / Prompt | Purpose |
|---|---|
| `cad_render_and_validate` | Execute `build123d`, `CadQuery`, or `OpenSCAD` code in a sandbox, return 4-angle multimodal PNG renders + bounding box/volume + downloadable `.step` / `.3mf` / `.stl` artifacts |
| `cad_printability_check` | Validate wall thickness, overhangs, manifoldness, and bed fit for FDM/SLA 3D printing |
| `hardware_spec_lookup` | Look up exact mechanical tolerances, metric fastener dimensions (M2–M10), heat-set inserts, bearings, and PCB mounting specs |
| `/cad` (Claude Code prompt) | End-to-end guided workflow: spec lookup → parametric build → 4-angle visual inspection → printability check → STEP/3MF export |

### MCP Protocol Features
- **Tool Annotations** (`readOnlyHint`, `idempotentHint`, `openWorldHint`) for safe auto-approval in MCP clients
- **Multimodal Image Returns** — 4-angle CAD inspection PNGs returned inline to vision-capable models
- **SSE Progress Notifications** (`notifications/progress`) — live progress bars in Claude Code & Claude Desktop during CAD renders and specialist reasoning
- **Dynamic Resource Templates** — direct URI access to generated artifacts and live domain snapshots
- **Local Artifact Auto-Save (`--save-artifacts <dir>` / `NEUROBOY_SAVE_ARTIFACTS_DIR`)** — opt-in automatic download of exported `.step`, `.3mf`, and `.stl` files with strict origin, filename, size (10 MB), and realpath containment checks

---

## Specialist Cartridges & Live Edge-Cached MCP Tools

| Model ID | Specialist | Live MCP Tools | Tier |
|---|---|---|---|
| `neuroboy/fin-01` | **Wall St. Quant** | `live_market_quote`, `sec_edgar_filings`, `crypto_market_data`, `macro_fx_rates`, `calc`, `ask_fin_01` | **Free** |
| `neuroboy/dev-02` | **Systems Dev** | `package_registry` (crates.io/PyPI/npm), `osv_vulnerabilities`, `github_repo_info`, `calc`, `ask_dev_02` | **Free** |
| `neuroboy/med-03` | **Clinical Reference** | `fda_drug_label`, `pubmed_literature`, `clinical_trials` (zero-storage privacy), `ask_med_03` | **Free** |
| `neuroboy/pwr-04` | **Grid Ops** | `grid_weather_solar` (80m wind/solar), `uk_carbon_intensity`, `calc`, `ask_pwr_04` | **Pro ($19/mo)** |
| `neuroboy/law-05` | **M&A Analysis** | `sec_edgar_filings` (8-K/S-4/DEFM14A), `web_search`, `calc`, `ask_law_05` | **Pro ($19/mo)** |
| `neuroboy/hip3-06` | **Hyperliquid HIP-3 Quant** | `hyperliquid_perp_ctx`, `hyperliquid_l2_book`, `hyperliquid_funding_history`, `calc`, `ask_hip3_06` | **Pro ($19/mo)** |
| `neuroboy/xrp-07` | **XRPL Protocol & DeFi** | Live Challenger MCP (`xrpl_network_status`, `xrpl_amm_info`, `xrpl_orderbook`, `xrpl_validator_perf`), `ask_xrp_07` | **Pro ($19/mo)** |

> **Free Tier (01–03):** Try immediately in browser, MCP, or offline Mac Metal — no signup required.  
> **Founding Pro ($19/mo):** Unlocks all 7+ cartridges (`PWR-04`, `LAW-05`, `HIP3-06`, `XRP-07` + future drops) and 100M monthly cloud tokens across Web, macOS, Windows, Cursor, and Claude Code → [neuroboy.ai/store](https://neuroboy.ai/store?utm_source=github).

---

## Measured H100 Benchmarks (Base Qwen3.5-9B vs NEUROBOY v4.6)

Evaluated head-to-head on Modal H100 (greedy decoding, 40 unseen multi-step Python TIR tasks + 50 frozen MCP tool-gate prompts + blinded 3-turn stability gates):

| Cartridge | Base 9B Multi-Step | NEUROBOY v4.6 | Lift | MCP Gate (Base → v4.6) | 3-Turn Stability |
|---|---|---|---|---|---|
| `FIN-01` Wall St. Quant | 10.0% | **100.0%** | **+90.0 pts** | 0% → 98% | **100%** |
| `DEV-02` Systems Dev | 13.3% | **82.5%** | **+69.2 pts** | 0% → 94% | **100%** |
| `MED-03` Clinical Reference | 3.3% | **100.0%** | **+96.7 pts** | 10% → 100% | **100%** |
| `PWR-04` Grid Ops | 3.3% | **95.0%** | **+91.7 pts** | 0% → 86% | **100%** |
| `LAW-05` M&A Analysis | 3.3% | **100.0%** | **+96.7 pts** | 0% → 100% | **100%** |
| `HIP3-06` Hyperliquid Quant | 3.3% | **100.0%** | **+96.7 pts** | 0% → 86% | **100%** |
| `XRP-07` XRPL Protocol | 6.7% | **90.0%** | **+83.3 pts** | 0% → 74% | **100%** |

Full methodology & caveats: [neuroboy.ai/benchmarks](https://neuroboy.ai/benchmarks?utm_source=github).

---

## Included in This Repository

- `.claude-plugin/plugin.json` + `commands/` — Ready-to-use Claude Code slash commands (`/cad`, `/fin`, `/dev`, `/hip3`, `/xrp`)
- `.cursor/mcp.json` & `.vscode/mcp.json` — Drop-in IDE MCP configs
- `server.json` — Official MCP Registry descriptor (`https://neuroboy.ai/mcp`)
- Desktop apps (signed & Apple-notarized macOS Apple Silicon `.dmg` + Windows x64 `.exe`): [neuroboy.ai](https://neuroboy.ai/?utm_source=github)

## License

MIT — see [LICENSE](./LICENSE).
