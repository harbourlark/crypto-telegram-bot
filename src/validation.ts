import { ALL_EXCHANGES, type AlertDirection, type ExchangeId } from './types.js';

/** Thrown when user or caller input is rejected before any network request is made. */
export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

export const MIN_DEPTH = 1;
export const MAX_DEPTH = 100;
export const MAX_TELEGRAM_DEPTH = 15;
export const MAX_FUNDING_LIMIT = 50;

const SYMBOL_PATTERN = /^[A-Z0-9]{1,20}$/;
const EVM_ADDRESS_PATTERN = /^0x[a-fA-F0-9]{40}$/;

export function isExchangeId(value: string): value is ExchangeId {
  return (ALL_EXCHANGES as readonly string[]).includes(value);
}

/** Strips common quote suffixes (USDT, USDC, USD, PERP) and upper-cases a symbol. */
export function normalizeBase(symbol: string): string {
  return symbol
    .trim()
    .toUpperCase()
    .replace(/[-/_]?(USDT|USDC|USD|PERP)$/, '');
}

/** Normalises and validates a base symbol or coin, for example "btc-usdt" becomes "BTC". */
export function validateSymbol(raw: unknown): string {
  if (typeof raw !== 'string' || raw.trim() === '') {
    throw new ValidationError('Symbol is required, for example BTC');
  }
  const base = normalizeBase(raw);
  if (!SYMBOL_PATTERN.test(base)) {
    throw new ValidationError(`Invalid symbol "${raw.trim().slice(0, 32)}": use 1-20 letters or digits, for example BTC`);
  }
  return base;
}

/** Parses an exchange name case-insensitively and rejects unknown exchanges. */
export function parseExchangeId(raw: unknown): ExchangeId {
  const value = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (!isExchangeId(value)) {
    const shown = typeof raw === 'string' ? raw.trim().slice(0, 32) : String(raw);
    throw new ValidationError(`Unknown exchange "${shown}". Choose one of: ${ALL_EXCHANGES.join(', ')}`);
  }
  return value;
}

/** Validates and de-duplicates a list of exchanges, preserving first-seen order. */
export function dedupeExchanges(exchanges: readonly string[]): ExchangeId[] {
  const seen = new Set<ExchangeId>();
  for (const raw of exchanges) {
    seen.add(parseExchangeId(raw));
  }
  if (seen.size === 0) {
    throw new ValidationError('At least one exchange is required');
  }
  return Array.from(seen);
}

/** Validates an integer depth or limit within inclusive bounds. */
export function validateDepth(raw: unknown, min = MIN_DEPTH, max = MAX_DEPTH): number {
  const value = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : raw;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new ValidationError(`Depth must be a whole number between ${min} and ${max}`);
  }
  return value;
}

export function isValidEvmAddress(address: string): boolean {
  return typeof address === 'string' && EVM_ADDRESS_PATTERN.test(address.trim());
}

/** Validates a 0x-prefixed 40 hex character wallet address and returns it trimmed. */
export function validateWalletAddress(raw: unknown): string {
  if (typeof raw !== 'string' || !isValidEvmAddress(raw)) {
    throw new ValidationError('Wallet address must be 0x followed by 40 hex characters');
  }
  return raw.trim();
}

/** Validates an alert target price: must be a positive finite number. */
export function validateTargetPrice(raw: unknown): number {
  const value = typeof raw === 'string' && raw.trim() !== '' ? Number(raw.replace(/,/g, '')) : raw;
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new ValidationError('Target price must be a positive number, for example 100000');
  }
  return value;
}

export function validateAlertDirection(raw: unknown): AlertDirection {
  const value = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (value !== 'above' && value !== 'below') {
    throw new ValidationError('Direction must be "above" or "below"');
  }
  return value;
}
