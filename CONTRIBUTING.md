# Contributing

Thanks for helping improve crypto-telegram-bot.

## Development

```bash
npm install
npm run typecheck
npm run build
npm run smoke
```

`npm run smoke` hits live mainnet public endpoints through the Siebly SDKs and needs no Telegram token or API keys. Please run it before opening a pull request, and add a check to `src/examples/smoke.ts` for any new behaviour.

## Guidelines

- Strict, idiomatic TypeScript. Reuse the types exported by the Siebly SDKs rather than casting.
- Use the Siebly SDK clients via `src/clients.ts`. Do not hardcode exchange REST or WebSocket URLs or add raw `fetch` calls.
- Validate user input in `src/validation.ts` and throw `ValidationError` so Telegram handlers reply with usage text.
- Keep all 10 supported exchanges working: Hyperliquid, Binance, Bybit, OKX, Bitget, KuCoin, Gate.io, Coinbase, Kraken, and HTX.
- UK English in docs and messages.
- Add a line to `CHANGELOG.md` under an Unreleased heading.
