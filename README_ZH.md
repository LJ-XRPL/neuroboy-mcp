# NEUROBOY MCP — 面向 Claude Code、Cursor 与 Codex 的免费免 Key MCP 服务器与 32MB 专业 AI 卡带

[English](README.md) | [日本語](README_JA.md) | **简体中文**

**NEUROBOY 9B** 将单个 Qwen3.5-9B 底座与 **7 张可 5ms 热切换的 29.6MB 专业领域 AI 卡带**（默认 32K 上下文）及 **15 个免费只读边缘缓存 MCP 数据工具** 结合，通过 Streamable HTTP MCP、OpenAI `/v1` 与 Anthropic `/v1/messages` 接口即连即用。

- **Streamable HTTP MCP 端点:** `https://neuroboy.ai/mcp`
- **中文接入指南:** https://neuroboy.ai/zh/mcp-guide
- **16GB Mac 本地离线 AI:** https://neuroboy.ai/zh/local-ai
- **在线免费体验（免注册）:** https://neuroboy.ai/?utm_source=github

---

## 10 秒接入

### Claude Code（一行命令，免 API Key）
```bash
claude mcp add --transport http neuroboy https://neuroboy.ai/mcp
```

### Claude Desktop / Stdio 客户端（`npx` 零依赖）
```json
{
  "mcpServers": {
    "neuroboy": {
      "command": "npx",
      "args": ["-y", "neuroboy-mcp@0.6.13"]
    }
  }
}
```

### Cursor / Windsurf（`.cursor/mcp.json`）
```json
{
  "mcpServers": {
    "neuroboy": {
      "url": "https://neuroboy.ai/mcp"
    }
  }
}
```

---

## 核心免费只读 MCP 数据工具（免注册 / 免密钥）

| 领域 | 工具名称 | 能力说明 |
| :--- | :--- | :--- |
| 美股财报（`FIN-01`） | `sec_xbrl_financials`, `sec_edgar_filings`, `live_market_quote` | 直连 SEC EDGAR 官方 XBRL，自动计算 TTM 自由现金流、净负债与实时股价 |
| Rust / 安全（`DEV-02`） | `osv_vulnerabilities`, `package_registry`, `github_repo_info` | 实时核验 crates.io / PyPI / npm 最新版本与 Google OSV.dev / RustSec 漏洞 |
| Hyperliquid（`HIP3-06`） | `hyperliquid_perp_ctx`, `hyperliquid_l2_book`, `hyperliquid_funding_history` | 实时标记价、1h 资金费率、OI、HIP-3 标的与 L2 盘口滑点 |
| XRPL（`XRP-07`） | `xrpl_amm_info`, `xrpl_orderbook`, `xrpl_path_find`, `xrpl_validator_perf` | 只读查询 XRPL 主网 XLS-30 AMM 池、CLOB 订单簿与验证节点性能 |
| 临床医学（`MED-03`） | `fda_drug_label`, `pubmed_literature`, `clinical_trials` | 零隐私外泄查询 OpenFDA 说明书、PubMed 文献与 ClinicalTrials.gov |

所有数据工具均为**严格只读**（无需钱包私钥，无任何写入或交易签名权限）。

## macOS Apple Silicon 本地离线客户端（已签名与 Apple 公证）
```bash
brew install --cask LJ-XRPL/neuroboy/neuroboy
```
