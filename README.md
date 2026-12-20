# crypto-telegram-bot

A strict TypeScript Telegram bot built with [grammY](https://grammy.dev/) for live Hyperliquid perpetuals, funding rates, read-only wallet position lookups, WebSocket price alerts, and 10-exchange market data comparisons.

Powered by the [Siebly](https://siebly.io) TypeScript exchange SDKs ([docs.siebly.com](https://docs.siebly.com/) | [siebly.com](https://siebly.com)) with zero hardcoded exchange URLs and zero exchange API keys required for market data.

## Features

- **`/price <SYMBOL> [EXCHANGE]`**: Live top-of-book bid, ask, mid price, spread in bps, and round-trip latency (defaults to Hyperliquid).
- **`/compare <SYMBOL>`**: Parallel 10-exchange price and spread table sorted by tightest spread across Hyperliquid, Binance, Bybit, OKX, Bitget, KuCoin, Gate.io, Coinbase, Kraken, and HTX.
- **`/depth <SYMBOL> [EXCHANGE] [LEVELS]`**: Formatted L2 order book ladder with per-level USD notional and spread.
- **`/funding [COINS...]`**: Live Hyperliquid perpetual mark price, 1h funding rate, annualised APR, and 24h volume via [`@siebly/hyperliquid-api`](https://docs.siebly.com/hyperliquid/).
- **`/wallet <0xADDRESS>`**: Read-only Hyperliquid perpetual account equity, margin usage, open orders, and open positions for any EVM address.
- **`/alert <COIN> <above|below> <PRICE>`**: Real-time Hyperliquid WebSocket (`allMids`) price alert that pushes a Telegram message the moment a live mid price crosses your target (`/alerts` to list, `/unalert <ID>` to cancel).
- **Interactive quick menu**: Inline keyboard buttons on `/start` and `/help` for one-tap BTC spread, Hyperliquid funding, ETH depth, and SOL price checks.

## Supported Exchanges & SDKs

Every exchange adapter uses its typed Siebly SDK directly (no raw `fetch` calls or hardcoded endpoints):

| Exchange | Market Format | SDK | GitHub |
|---|---|---|---|
| Hyperliquid | `BTC-PERP` | `@siebly/hyperliquid-api` | [sieblyio/hyperliquid-api](https://github.com/sieblyio/hyperliquid-api) |
| Binance | `BTCUSDT` | `binance` | [sieblyio/binance](https://github.com/sieblyio/binance) |
| Bybit | `BTCUSDT` | `bybit-api` | [sieblyio/bybit-api](https://github.com/sieblyio/bybit-api) |
| OKX | `BTC-USDT` | `okx-api` | [sieblyio/okx-api](https://github.com/sieblyio/okx-api) |
| Bitget | `BTCUSDT` | `bitget-api` | [sieblyio/bitget-api](https://github.com/sieblyio/bitget-api) |
| KuCoin | `BTC-USDT` | `kucoin-api` | [sieblyio/kucoin-api](https://github.com/sieblyio/kucoin-api) |
| Gate.io | `BTC_USDT` | `gateio-api` | [sieblyio/gateio-api](https://github.com/sieblyio/gateio-api) |
| Coinbase | `BTC-USD` | `coinbase-api` | [sieblyio/coinbase-api](https://github.com/sieblyio/coinbase-api) |
| Kraken | `XBTUSD` | `@siebly/kraken-api` | [sieblyio/kraken-api](https://github.com/sieblyio/kraken-api) |
| HTX | `btcusdt` | `@siebly/htx-api` | [sieblyio/htx-api](https://github.com/sieblyio/htx-api) |

## Quick Start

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

## Programmatic Usage

You can mount the commands on an existing grammY `Bot` or create a standalone instance:

```ts
import { createCryptoTelegramBot } from 'crypto-telegram-bot';

const handle = createCryptoTelegramBot(process.env.TELEGRAM_BOT_TOKEN!, {
  testnet: false,
  onError: (err) => console.error(err),
});

await handle.bot.start();
```

## Security Notes

This bot is strictly read-only and does not require exchange API keys or private keys. If you fork or extend it to support authenticated account or order commands, always lock exchange API keys to strict IP whitelists and grant only the minimum permissions required for the capabilities you use.

## Documentation & Resources

- Hyperliquid TypeScript SDK guide: [docs.siebly.com/hyperliquid](https://docs.siebly.com/hyperliquid/)
- Full multi-exchange SDK documentation: [docs.siebly.com](https://docs.siebly.com/)
- Siebly SDK ecosystem: [siebly.io](https://siebly.io) | [siebly.com](https://siebly.com)

## Licence

MIT
