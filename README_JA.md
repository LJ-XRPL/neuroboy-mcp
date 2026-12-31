# NEUROBOY MCP — Claude Code・Cursor・Codex対応の無料MCPサーバー＆32MB専門AIカートリッジ

[English](README.md) | **日本語** | [简体中文](README_ZH.md)

**NEUROBOY 9B** は、1つの Qwen3.5-9B ベースコアに **7つの 29.6MB 専門AIカートリッジ**（`5ms` でホットスワップ・32K コンテキスト）と **15の無料・読み取り専用MCPライブデータツール** を組み合わせた開発者向けAIプラットフォームです。

- **Streamable HTTP MCP:** `https://neuroboy.ai/mcp`
- **日本語ガイド:** https://neuroboy.ai/ja/mcp-guide
- **16GB Mac オフラインローカルAI:** https://neuroboy.ai/ja/local-ai
- **無料ライブコンソール（登録不要）:** https://neuroboy.ai/?utm_source=github

---

## 10秒セットアップ

### Claude Code（1コマンド・APIキー不要）
```bash
claude mcp add --transport http neuroboy https://neuroboy.ai/mcp
```

### Claude Desktop / Stdio クライアント（`npx`）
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

## 主な無料・読み取り専用MCPデータツール（APIキー不要）

| 分野 | ツール名 | 内容 |
| :--- | :--- | :--- |
| 米国株・財務（`FIN-01`） | `sec_xbrl_financials`, `sec_edgar_filings`, `live_market_quote` | SEC EDGAR公式XBRLからTTM FCF・純負債・希薄化株数・10-K/10-Qを取得 |
| Rust・セキュリティ（`DEV-02`） | `osv_vulnerabilities`, `package_registry`, `github_repo_info` | crates.io / PyPI / npm の最新バージョンと OSV.dev・RustSec 脆弱性を検証 |
| XRPL（`XRP-07`） | `xrpl_amm_info`, `xrpl_orderbook`, `xrpl_path_find`, `xrpl_validator_perf` | XRPLメインネットの XLS-30 AMMプール・CLOB板・バリデータ稼働状況を照会 |
| Hyperliquid（`HIP3-06`） | `hyperliquid_perp_ctx`, `hyperliquid_l2_book`, `hyperliquid_funding_history` | マーク価格・1時間資金調達率・OI・L2板厚・スリッページを取得 |
| 医療・医薬（`MED-03`） | `fda_drug_label`, `pubmed_literature`, `clinical_trials` | OpenFDA添付文書・PubMed論文・ClinicalTrials.govを個人情報ゼロで照会 |

全データツールは**完全な読み取り専用**（ウォレット秘密鍵や取引署名権限は一切不要）です。

## macOS Apple Silicon オフラインアプリ（署名・Apple公証済）
```bash
brew install --cask LJ-XRPL/neuroboy/neuroboy
```
