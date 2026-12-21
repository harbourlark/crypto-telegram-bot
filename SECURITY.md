# Security policy

## Reporting a vulnerability

Please report security issues privately using [GitHub private vulnerability reporting](https://github.com/harbourlark/crypto-telegram-bot/security/advisories/new) rather than opening a public issue. Include steps to reproduce and the affected version. We aim to acknowledge reports within a few working days.

## Supported versions

Only the latest release on `main` receives fixes.

## Scope and design

- The bot is read-only. It needs no exchange API keys and never handles private keys.
- All exchange traffic goes through the official Siebly SDKs, which manage their own base URLs and transport. Do not add base URL overrides.
- Wallet lookups use a public address only.

## Guidance if you extend the bot

- Lock every exchange API key to a strict IP whitelist.
- Grant API keys only the minimum permissions needed for the capabilities you use. Never enable withdrawals for a bot.
- On Hyperliquid, use a dedicated API wallet (agent wallet) rather than your main wallet key, store it in a secret manager, and rotate it if exposed.
- Keep `TELEGRAM_BOT_TOKEN` out of source control and restrict any account or order command to an allow list of Telegram user IDs.
