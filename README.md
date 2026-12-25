# crypto-telegram-bot

[![npm version](https://img.shields.io/npm/v/crypto-telegram-bot.svg)](https://www.npmjs.com/package/crypto-telegram-bot)
[![CI](https://github.com/harbourlark/crypto-telegram-bot/actions/workflows/ci.yml/badge.svg)](https://github.com/harbourlark/crypto-telegram-bot/actions/workflows/ci.yml)
[![Licence: MIT](https://img.shields.io/badge/licence-MIT-blue.svg)](./LICENSE)
[![Node.js 20+](https://img.shields.io/badge/node-%3E%3D20-brightgreen.svg)](https://nodejs.org/)
[![TypeScript strict](https://img.shields.io/badge/TypeScript-strict-3178c6.svg)](./tsconfig.json)
[![grammY](https://img.shields.io/badge/built%20with-grammY-009dca.svg)](https://grammy.dev/)
[![Siebly SDKs](https://img.shields.io/badge/powered%20by-Siebly%20SDKs-6f42c1.svg)](https://siebly.io)

A strict TypeScript Telegram bot built with [grammY](https://grammy.dev/) for live Hyperliquid perpetuals, funding rates, read-only wallet position lookups, WebSocket price alerts, and 10-exchange market data comparisons.

Powered by the [Siebly](https://siebly.io) TypeScript and JavaScript exchange SDKs ([docs.siebly.com](https://docs.siebly.com/) | [siebly.com](https://siebly.com)), with zero hardcoded exchange URLs and zero exchange API keys required for market data.

## Contents

- [Features](#features)
- [Architecture](#architecture)
- [Quick start](#quick-start)
- [Telegram command reference](#telegram-command-reference)
- [Programmatic API](#programmatic-api)
- [Siebly SDKs used](#siebly-sdks-used)
- [Verification](#verification)
- [Security](#security)
- [Troubleshooting](#troubleshooting)
- [Related harbourlark projects](#related-harbourlark-projects)

## Features

- **`/price <SYMBOL> [EXCHANGE]`**: live top-of-book bid, ask, mid price, spread in bps, and round-trip latency (defaults to Hyperliquid).
- **`/compare <SYMBOL>`**: parallel 10-exchange price and spread table, sorted by tightest spread, across Hyperliquid, Binance, Bybit, OKX, Bitget, KuCoin, Gate.io, Coinbase, Kraken, and HTX.
- **`/depth <SYMBOL> [EXCHANGE] [LEVELS]`**: formatted L2 order book ladder with per-level USD notional and spread.
- **`/funding [COINS...]`**: live Hyperliquid perpetual mark price, 1h funding rate, annualised APR, and 24h volume via [`@siebly/hyperliquid-api`](https://docs.siebly.com/hyperliquid/).
- **`/wallet <0xADDRESS>`**: read-only Hyperliquid perpetual account equity, margin usage, open orders, and open positions for any address.
- **`/alert <COIN> <above|below> <PRICE>`**: real-time Hyperliquid WebSocket (`allMids`) price alert that pushes a Telegram message the moment a live mid price crosses your target.
- **Hardened input handling**: symbols, exchanges, depth, wallet addresses, and alert prices are validated before any request, and invalid or blank arguments get a friendly usage reply.
- **Cached SDK clients**: one lazily created Siebly REST client per exchange, reused across every command.
- **Clean shutdown**: the alert WebSocket closes idempotently when the last alert clears, when the bot stops, or on SIGINT and SIGTERM.

## Architecture

```
                 Telegram users
                       |
                       v
  +-----------------------------------------------+
  |  grammY Bot  (src/commands.ts)                |
  |  /price /compare /depth /funding /wallet      |
  |  /alert /alerts /unalert + inline quick menu  |
  +-----------------------+-----------------------+
                          |
          validation (src/validation.ts)
          symbols, exchanges, depth, address, price
                          |
        +-----------------+------------------+
        |                                    |
        v                                    v
  +---------------------------+   +--------------------------------+
  | Market data               |   | HyperliquidAlertWatcher        |
  | src/exchanges.ts          |   | src/hyperliquid.ts             |
  | src/hyperliquid.ts (REST) |   | one allMids WebSocket, opened  |
  +-------------+-------------+   | on first alert, closed once    |
                |                 | the last alert clears          |
                v                 +---------------+----------------+
  +---------------------------+                   |
  | Lazy client cache         |                   |
  | src/clients.ts            |                   |
  +-------------+-------------+                   |
                |                                 |
                v                                 v
  +------------------------------------------------------------+
  | Siebly SDKs: @siebly/hyperliquid-api, binance, bybit-api,   |
  | okx-api, bitget-api, kucoin-api, gateio-api, coinbase-api,  |
  | @siebly/kraken-api, @siebly/htx-api                         |
  +------------------------------------------------------------+
```

## Quick start

Requires Node.js 20+.

```bash
git clone https://github.com/harbourlark/crypto-telegram-bot.git
cd crypto-telegram-bot
npm install
npm run build
```

Run the live mainnet smoke test (no Telegram token or exchange API keys required):

```bash
npm run smoke
```

Start the Telegram bot with a token from `@BotFather`:

```bash
cp .env.example .env
TELEGRAM_BOT_TOKEN=123456:your-token npm start
```

### CLI options

```
crypto-telegram-bot [--testnet] [--version] [--help]
```

| Option | Description |
|---|---|
| `--testnet` | Use Hyperliquid testnet (same as `HYPERLIQUID_TESTNET=true`) |
| `-v`, `--version` | Print the version and exit |
| `-h`, `--help` | Print usage and exit |

Exit codes: `0` success, `1` runtime error (for example a missing `TELEGRAM_BOT_TOKEN`), `2` invalid CLI argument.

## Telegram command reference

| Command | Example | Notes |
|---|---|---|
| `/start`, `/help` | `/help` | Help text plus inline quick menu |
| `/price` | `/price ETH okx` | Default symbol BTC, default exchange hyperliquid |
| `/compare` | `/compare SOL` | All 10 exchanges in parallel, failures listed separately |
| `/depth` | `/depth BTC binance 10` | Levels 1 to 15, default 5 |
| `/funding` | `/funding BTC ETH SOL` | Up to 10 coins, duplicates ignored; blank shows the top 10 by volume |
| `/wallet` | `/wallet 0xabc...` | 0x plus 40 hex characters, read-only |
| `/alert` | `/alert BTC above 100000` | Direction `above` or `below`, price must be a positive number |
| `/alerts` | `/alerts` | Active alerts in this chat |
| `/unalert` | `/unalert A1` | Cancel by ID |

Symbols are case-insensitive and quote suffixes are stripped, so `btc`, `BTCUSDT`, `BTC-USD`, and `BTC-PERP` all resolve to `BTC`.

## Programmatic API

Mount the commands on an existing grammY `Bot`, create a standalone instance, or use the market data helpers directly:

```ts
import {
  compareTickers,
  createCryptoTelegramBot,
  fetchHyperliquidFunding,
  getPublicClient,
} from 'crypto-telegram-bot';

const handle = createCryptoTelegramBot(process.env.TELEGRAM_BOT_TOKEN ?? '', {
  testnet: false,
  onError: (err) => console.error(err),
});
await handle.bot.start();

// Market data without Telegram
const cmp = await compareTickers('ETH', ['binance', 'okx', 'hyperliquid']);
const funding = await fetchHyperliquidFunding(['BTC', 'ETH'], 5);

// Reuse the cached, typed Siebly SDK client for anything else
const binance = getPublicClient('binance');
const ticker = await binance.get24hrChangeStatistics({ symbol: 'BTCUSDT' });
```

| Export | Description |
|---|---|
| `createCryptoTelegramBot(token, options)` | Creates a grammY bot with all commands; returns `{ bot, alerts, stop }` (`stop` is idempotent) |
| `registerCryptoCommands(bot, alerts, options)` | Registers the commands on your own `Bot` |
| `fetchTicker(exchange, symbol)` / `fetchExchangeOrderBook(exchange, symbol, depth)` | Normalised top of book and L2 depth (depth 1 to 100) |
| `compareTickers(symbol, exchanges?)` | Parallel compare; exchanges are validated and de-duplicated |
| `fetchHyperliquidFunding(coins?, limit?, testnet?)` | Funding, mark, oracle, open interest, and 24h volume |
| `fetchHyperliquidWallet(address, testnet?)` | Read-only account overview |
| `HyperliquidAlertWatcher` | `addAlert`, `removeAlert`, `clearAlerts`, `listAlerts`, idempotent `close()`, `isActive` |
| `getPublicClient(exchange)` / `getHyperliquidClient(testnet?)` / `clearClientCache()` | Lazy per-exchange Siebly REST client cache |
| `validateSymbol`, `parseExchangeId`, `dedupeExchanges`, `validateDepth`, `validateWalletAddress`, `validateTargetPrice`, `ValidationError` | Input validation helpers |

### Zero-network analytics subpath (`crypto-telegram-bot/analytics`)

Import the pure analytics helpers without starting a Telegram bot or opening any network sockets:

```ts
import {
  evaluatePriceAlert,
  summariseComparison,
  summariseFundingRows,
  summariseOrderBookDepth,
  summariseWalletRisk,
} from 'crypto-telegram-bot/analytics';
import {
  compareTickers,
  formatComparisonSummaryHtml,
} from 'crypto-telegram-bot';

const comparison = await compareTickers('BTC');
const summary = summariseComparison(comparison);
console.log(formatComparisonSummaryHtml(summary));
```

## Siebly SDKs used

Every exchange adapter uses its typed Siebly SDK directly, with no raw `fetch` calls or hardcoded endpoints. The SDKs handle base URLs, transport, and WebSocket reconnects.

| Exchange | Market format | npm package | GitHub | Docs |
|---|---|---|---|---|
| Hyperliquid | `BTC-PERP` | [`@siebly/hyperliquid-api`](https://www.npmjs.com/package/@siebly/hyperliquid-api) | [sieblyio/hyperliquid-api](https://github.com/sieblyio/hyperliquid-api) | [docs.siebly.com/hyperliquid](https://docs.siebly.com/hyperliquid/) |
| Binance | `BTCUSDT` | [`binance`](https://www.npmjs.com/package/binance) | [sieblyio/binance](https://github.com/sieblyio/binance) | [siebly.io](https://siebly.io) |
| Bybit | `BTCUSDT` | [`bybit-api`](https://www.npmjs.com/package/bybit-api) | [sieblyio/bybit-api](https://github.com/sieblyio/bybit-api) | [siebly.com](https://siebly.com) |
| OKX | `BTC-USDT` | [`okx-api`](https://www.npmjs.com/package/okx-api) | [sieblyio/okx-api](https://github.com/sieblyio/okx-api) | [docs.siebly.com/okx/](https://docs.siebly.com/okx/) |
| Bitget | `BTCUSDT` | [`bitget-api`](https://www.npmjs.com/package/bitget-api) | [sieblyio/bitget-api](https://github.com/sieblyio/bitget-api) | [siebly.io](https://siebly.io) |
| KuCoin | `BTC-USDT` | [`kucoin-api`](https://www.npmjs.com/package/kucoin-api) | [sieblyio/kucoin-api](https://github.com/sieblyio/kucoin-api) | [siebly.com](https://siebly.com) |
| Gate.io | `BTC_USDT` | [`gateio-api`](https://www.npmjs.com/package/gateio-api) | [sieblyio/gateio-api](https://github.com/sieblyio/gateio-api) | [docs.siebly.com/gateio/](https://docs.siebly.com/gateio/) |
| Coinbase | `BTC-USD` | [`coinbase-api`](https://www.npmjs.com/package/coinbase-api) | [sieblyio/coinbase-api](https://github.com/sieblyio/coinbase-api) | [siebly.io](https://siebly.io) |
| Kraken | `XBTUSD` | [`@siebly/kraken-api`](https://www.npmjs.com/package/@siebly/kraken-api) | [sieblyio/kraken-api](https://github.com/sieblyio/kraken-api) | [siebly.com](https://siebly.com) |
| HTX | `btcusdt` | [`@siebly/htx-api`](https://www.npmjs.com/package/@siebly/htx-api) | [sieblyio/htx-api](https://github.com/sieblyio/htx-api) | [docs.siebly.com/htx/](https://docs.siebly.com/htx/) |

## Verification

`npm run smoke` runs a zero-key, live mainnet check end to end (no Telegram token or exchange API keys):

- client cache reuse and `clearClientCache()`
- CLI `--help`, `--version`, invalid argument (exit code 2), and missing token (exit code 1)
- validation rejections for symbols, unknown exchanges, depth bounds, wallet addresses, and alert prices
- exchange list de-duplication
- 10/10 live exchange compare plus an individual live ticker for each exchange
- Hyperliquid L2 depth, funding, and a read-only wallet lookup
- a live Hyperliquid `allMids` WebSocket alert trigger with clean, idempotent teardown
- grammY command dispatch, including invalid argument replies, with Telegram API calls intercepted locally

The full release check is:

```bash
npm run typecheck && npm run build && npm test && npm run smoke && npm pack --dry-run
```

## Security

This bot is read-only and needs no exchange API keys or private keys.

- **Exchange API keys**: if you fork it to add account or order commands, lock every key to a strict IP whitelist and grant only the minimum permissions needed (read-only where possible, never withdrawals).
- **Hyperliquid**: never use your main wallet private key in a bot. Create a dedicated Hyperliquid API wallet (agent wallet) for trading, keep its key in a secret store, and rotate it if it is ever exposed. Wallet lookups here only need a public address.
- **Telegram token**: keep `TELEGRAM_BOT_TOKEN` out of source control and regenerate it with `@BotFather` if leaked. If you add trading commands, restrict them to an allow list of Telegram user IDs.

See [SECURITY.md](./SECURITY.md) for how to report a vulnerability.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `Missing TELEGRAM_BOT_TOKEN` | Export the token from `@BotFather` or put it in `.env` |
| `Unknown exchange` | Use one of: hyperliquid, binance, bybit, okx, bitget, kucoin, gateio, coinbase, kraken, htx |
| `/compare` lists an exchange under errors | That market may not exist on that venue, or the venue is restricted from your region; the other exchanges still return |
| Bot does not answer in a group | Disable privacy mode with `@BotFather` or address commands as `/price@your_bot` |
| `409 Conflict` from Telegram | Another instance is polling with the same token; stop it first |
| Alerts never fire | Check the coin is a listed Hyperliquid perpetual (for example `/funding SOL`) and that the target is on the right side of the market |

## Related harbourlark projects

- [harbourlark/crypto-discord-bot](https://github.com/harbourlark/crypto-discord-bot): the same market commands as a Discord bot.
- [harbourlark/crypto-slack-bot](https://github.com/harbourlark/crypto-slack-bot): Slack bot over the same Siebly SDKs.
- [harbourlark/hyperliquid-api-mcp](https://github.com/harbourlark/hyperliquid-api-mcp): Hyperliquid MCP server for AI coding agents.
- [harbourlark/crypto-exchange-mcp-server](https://github.com/harbourlark/crypto-exchange-mcp-server): multi-exchange MCP server.
- [harbourlark/crypto-anthropic-tools](https://github.com/harbourlark/crypto-anthropic-tools): Claude tool definitions for live crypto market data.
- [harbourlark/echarts-crypto-live](https://github.com/harbourlark/echarts-crypto-live): live ECharts crypto charts.
- [harbourlark/tradingview-hyperliquid-webhook](https://github.com/harbourlark/tradingview-hyperliquid-webhook): TradingView alerts to Hyperliquid.

## Documentation and resources

- Hyperliquid TypeScript SDK guide: [docs.siebly.com/hyperliquid](https://docs.siebly.com/hyperliquid/)
- Full multi-exchange SDK documentation: [docs.siebly.com](https://docs.siebly.com/)
- Siebly SDK ecosystem: [siebly.io](https://siebly.io) | [siebly.com](https://siebly.com)

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md) and [CHANGELOG.md](./CHANGELOG.md).

## Licence

MIT
