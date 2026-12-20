#!/usr/bin/env node
import { createCryptoTelegramBot } from './commands.js';

const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
if (!token) {
  console.error('Missing TELEGRAM_BOT_TOKEN environment variable.');
  process.exit(1);
}

const testnet = process.env.HYPERLIQUID_TESTNET === 'true';
const handle = createCryptoTelegramBot(token, {
  testnet,
  onError: (err) => {
    console.error('[crypto-telegram-bot error]', err);
  },
});

const shutdown = async (signal: string) => {
  console.log(`Received ${signal}, shutting down...`);
  await handle.stop();
  process.exit(0);
};

process.once('SIGINT', () => void shutdown('SIGINT'));
process.once('SIGTERM', () => void shutdown('SIGTERM'));

console.log(`Starting crypto-telegram-bot (Hyperliquid ${testnet ? 'testnet' : 'mainnet'})...`);
await handle.bot.start();
