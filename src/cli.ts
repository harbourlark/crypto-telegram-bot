#!/usr/bin/env node
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createCryptoTelegramBot, type CryptoBotHandle } from './commands.js';

export const EXIT_OK = 0;
export const EXIT_RUNTIME_ERROR = 1;
export const EXIT_USAGE = 2;

export const CLI_HELP = `crypto-telegram-bot - grammY Telegram bot for Hyperliquid and 10 crypto exchanges (Siebly SDKs)

Usage:
  TELEGRAM_BOT_TOKEN=123:abc crypto-telegram-bot [options]

Options:
  --testnet        Use Hyperliquid testnet (same as HYPERLIQUID_TESTNET=true)
  -v, --version    Print the version and exit
  -h, --help       Print this help and exit

Environment:
  TELEGRAM_BOT_TOKEN   Bot token from @BotFather (required to start the bot)
  HYPERLIQUID_TESTNET  "true" to use Hyperliquid testnet

Docs: https://docs.siebly.com/ | https://siebly.io`;

export function readVersion(): string {
  const pkg: unknown = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  if (pkg && typeof pkg === 'object' && 'version' in pkg && typeof pkg.version === 'string') {
    return pkg.version;
  }
  return '0.0.0';
}

export type CliArgs =
  | { kind: 'help' }
  | { kind: 'version' }
  | { kind: 'run'; testnet: boolean }
  | { kind: 'error'; message: string };

export function parseCliArgs(argv: readonly string[]): CliArgs {
  let testnet = false;
  for (const arg of argv) {
    if (arg === '-h' || arg === '--help') return { kind: 'help' };
    if (arg === '-v' || arg === '--version') return { kind: 'version' };
    if (arg === '--testnet') {
      testnet = true;
      continue;
    }
    return { kind: 'error', message: `Unknown argument: ${arg}` };
  }
  return { kind: 'run', testnet };
}

export async function runCli(argv: readonly string[]): Promise<number> {
  const args = parseCliArgs(argv);
  if (args.kind === 'help') {
    console.log(CLI_HELP);
    return EXIT_OK;
  }
  if (args.kind === 'version') {
    console.log(readVersion());
    return EXIT_OK;
  }
  if (args.kind === 'error') {
    console.error(`${args.message}\n\n${CLI_HELP}`);
    return EXIT_USAGE;
  }

  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) {
    console.error('Missing TELEGRAM_BOT_TOKEN environment variable. Run with --help for usage.');
    return EXIT_RUNTIME_ERROR;
  }

  const testnet = args.testnet || process.env.HYPERLIQUID_TESTNET === 'true';
  const handle: CryptoBotHandle = createCryptoTelegramBot(token, {
    testnet,
    onError: (err) => {
      console.error('[crypto-telegram-bot error]', err);
    },
  });

  let shuttingDown = false;
  const shutdown = (signal: NodeJS.Signals) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`Received ${signal}, shutting down...`);
    handle
      .stop()
      .catch((err: unknown) => console.error('[crypto-telegram-bot shutdown error]', err))
      .finally(() => process.exit(EXIT_OK));
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);

  console.log(`Starting crypto-telegram-bot v${readVersion()} (Hyperliquid ${testnet ? 'testnet' : 'mainnet'})...`);
  await handle.bot.start();
  return EXIT_OK;
}

function isEntrypoint(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntrypoint()) {
  runCli(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (err: unknown) => {
      console.error('[crypto-telegram-bot fatal]', err);
      process.exit(EXIT_RUNTIME_ERROR);
    },
  );
}
