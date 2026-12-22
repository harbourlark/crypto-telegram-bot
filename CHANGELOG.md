# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [0.2.0] - 2026-12-22

### Added

- Pure zero-network `crypto-telegram-bot/analytics` subpath export (also re-exported from the package root): `summariseComparison`, `summariseOrderBookDepth`, `summariseFundingRows`, `evaluatePriceAlert`, and `summariseWalletRisk`.
- Additive Telegram HTML summary formatters: `formatComparisonSummaryHtml`, `formatOrderBookSummaryHtml`, and `formatWalletRiskHtml`.
- Deterministic `node:test` unit test suite (`tests/analytics.test.mjs`) wired into `npm test`, `prepublishOnly`, and Node 20/22 CI.
- Extended live mainnet smoke test covering the analytics helpers and summary HTML formatters across all 10 active Siebly SDKs.

## [0.1.1] - 2026-12-21

### Added

- `src/clients.ts`: lazy per-exchange Siebly REST client cache with `getPublicClient()`, `getHyperliquidClient(testnet?)`, and `clearClientCache()`.
- `src/validation.ts`: `ValidationError` plus validators for symbols, exchange names, exchange list de-duplication, depth bounds, wallet addresses, alert directions, and alert target prices.
- `HyperliquidAlertWatcher.clearAlerts()`, `isActive`, and `size`.
- CLI `--help`, `--version`, and `--testnet`, with exit code 2 for invalid arguments.
- Expanded zero-key live mainnet smoke test covering the cache, CLI, validation, all 10 exchanges, Hyperliquid REST and WebSocket, and grammY dispatch.
- `SECURITY.md`, `CONTRIBUTING.md`, and this changelog.

### Changed

- All REST calls reuse cached Siebly SDK clients instead of creating a client per call.
- Telegram handlers reply with usage text for invalid or blank arguments and with a short notice on upstream errors.
- `compareTickers()` validates and de-duplicates its exchange list.
- `package.json`: author, `./package.json` export, `prepublishOnly`, `files` excludes compiled examples, broader keywords.

### Fixed

- Hyperliquid `allMids` WebSocket teardown is idempotent, closes when the last alert clears or the bot stops, and the CLI shuts down cleanly once on SIGINT or SIGTERM.
- The CLI only runs when invoked as the entrypoint (resolved with `realpathSync`), so importing it has no side effects.

## [0.1.0] - 2026-12-20

- Initial release.
