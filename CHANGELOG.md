# Changelog

All notable changes to `neuroboy-mcp` are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).
Intermediate patch numbers not listed below (such as `0.6.12`, `0.6.14`, and `0.6.15`) were internal builds aligned with the main NEUROBOY platform release train and were not published separately.

## [Unreleased]

### Added
- Added [`SECURITY.md`](./SECURITY.md) documenting supported versions, private vulnerability reporting, rules of engagement, response targets, and the stdio bridge / remote MCP security model.
- Added [`CHANGELOG.md`](./CHANGELOG.md) tracking releases from `v0.6.11` through `v0.6.17`.

## [0.6.17] - 2027-01-01

### Security
- First npm release (`neuroboy-mcp@0.6.17`) shipping the hardened `--save-artifacts` implementation from commit `642c526` (which landed in git before tag `v0.6.16`, after `0.6.16` had already been published to npm). Users running `neuroboy-mcp@0.6.16` with `--save-artifacts` should upgrade to `0.6.17`.

### Changed
- Removed the optional `Authorization` header declaration from the `https://neuroboy.ai/mcp` remote entry in `server.json` so registries and clients connect without prompting for credentials.
- Advertised `https://neuroboy.ai/mcp/pro` as the dedicated OAuth Streamable HTTP endpoint in `server.json`.
- Updated package, bridge, plugin, README (EN/JA/ZH), and Smithery metadata to `0.6.17`.

## [0.6.16] - 2027-01-01

### Added
- Added automated CI and registry syndication workflow (`.github/workflows/publish-registries.yml`) covering syntax checks, unit tests, manifest validation, npm provenance publishing, and Official MCP Registry syncing (`mcp-publisher` pinned with SHA-256 verification).
- Enriched `glama.json`, `smithery.yaml`, and `server.json` metadata and added `.zenodo.json` citation metadata.
- Added opt-in `--save-artifacts <dir>` / `NEUROBOY_SAVE_ARTIFACTS_DIR` support for automatic local download of exported `.step`, `.3mf`, and `.stl` CAD artifacts, plus explicit unit test coverage for SSE `notifications/progress` forwarding in the stdio bridge.
- Added Japanese (`README_JA.md`) and Simplified Chinese (`README_ZH.md`) setup guides and updated documentation for all major agent harnesses (Codex, Claude Code, Cursor, VS Code, Windsurf, Claude Desktop).

### Security
- Hardened `--save-artifacts` in `bin/neuroboy-mcp.mjs` (commit `642c526`, included in git tag `v0.6.16` and published to npm in `0.6.17`): restricted auto-downloads strictly to `cad_render_and_validate` `structuredContent.artifacts` UUID filenames under `/cad-artifacts/`, stripped `Authorization` headers on artifact fetches, disabled redirects, enforced `realpath` containment and non-overwriting atomic `link()` writes, and bounded artifact download concurrency and queue size.

### Changed
- Updated repository, plugin, and documentation links to the `neuroboy-ai/neuroboy-mcp` organization namespace.

## [0.6.13] - 2026-12-30

### Added
- Introduced the zero-dependency `neuroboy-mcp` stdio-to-Streamable-HTTP bridge (`bin/neuroboy-mcp.mjs`) with SSE notification forwarding and unit test suite (`test/bridge.test.mjs`).
- Extended the Official MCP Registry descriptor (`server.json`) with npm/stdio package metadata and environment variable declarations.
- Added `glama.json`, `smithery.yaml`, and a non-root Node 22 `Dockerfile`.
- Updated README with 1-click install badges (Claude, Cursor, VS Code, npm) and v4.6 H100 benchmark results.

## [0.6.11] - 2026-12-28

### Added
- Initial public release of the NEUROBOY 9B Streamable HTTP MCP server starter (`https://neuroboy.ai/mcp`), `server.json`, Claude Code plugin (`.claude-plugin/plugin.json` and slash commands), Cursor/VS Code configs, H100 benchmark summary, and animated setup demo.

[Unreleased]: https://github.com/neuroboy-ai/neuroboy-mcp/compare/v0.6.17...HEAD
[0.6.17]: https://github.com/neuroboy-ai/neuroboy-mcp/compare/v0.6.16...v0.6.17
[0.6.16]: https://github.com/neuroboy-ai/neuroboy-mcp/compare/07ecc7c...v0.6.16
[0.6.13]: https://github.com/neuroboy-ai/neuroboy-mcp/compare/v0.6.11...07ecc7c
[0.6.11]: https://github.com/neuroboy-ai/neuroboy-mcp/releases/tag/v0.6.11
