import { Bot, InlineKeyboard, type Context } from 'grammy';
import { compareTickers, fetchExchangeOrderBook, fetchTicker } from './exchanges.js';
import {
  formatAlertsHtml,
  formatCompareHtml,
  formatFundingHtml,
  formatOrderBookHtml,
  formatTickerHtml,
  formatTriggeredAlertHtml,
  formatWalletHtml,
  escapeHtml,
} from './formatters.js';
import {
  HyperliquidAlertWatcher,
  fetchHyperliquidFunding,
  fetchHyperliquidWallet,
} from './hyperliquid.js';
import { ALL_EXCHANGES } from './types.js';
import {
  MAX_TELEGRAM_DEPTH,
  ValidationError,
  isExchangeId,
  parseExchangeId,
  validateAlertDirection,
  validateDepth,
  validateSymbol,
  validateTargetPrice,
  validateWalletAddress,
} from './validation.js';

export interface CryptoBotOptions {
  testnet?: boolean;
  onError?: (error: unknown) => void;
}

export interface CryptoBotHandle {
  bot: Bot;
  alerts: HyperliquidAlertWatcher;
  stop: () => Promise<void>;
}

const QUICK_MENU = new InlineKeyboard()
  .text('BTC 10-Exchange Spread', 'cmd:compare:BTC')
  .text('Hyperliquid Funding', 'cmd:funding:top')
  .row()
  .text('ETH Hyperliquid Depth', 'cmd:depth:ETH:hyperliquid')
  .text('SOL Price', 'cmd:price:SOL:hyperliquid');

const HELP_TEXT = [
  '<b>Crypto Market Telegram Bot</b>',
  'Read-only market data across Hyperliquid, Binance, Bybit, OKX, Bitget, KuCoin, Gate.io, Coinbase, Kraken, and HTX.',
  '',
  '<b>Commands:</b>',
  '<code>/price BTC [exchange]</code> - Top-of-book bid, ask, mid, and spread (default: hyperliquid)',
  '<code>/compare BTC</code> - Compare live mid price and spread across all 10 exchanges',
  '<code>/depth ETH [exchange] [levels]</code> - Live L2 order book ladder (default: hyperliquid, 5 levels)',
  '<code>/funding [BTC ETH SOL]</code> - Hyperliquid perpetual funding rates, mark price, and 24h volume',
  '<code>/wallet 0x...</code> - Read-only Hyperliquid perpetual account equity and open positions',
  '<code>/alert BTC above 100000</code> - Live Hyperliquid WebSocket mid-price alert',
  '<code>/alerts</code> - List active alerts in this chat',
  '<code>/unalert A1</code> - Cancel an active alert by ID',
  '',
  `Exchanges: <code>${ALL_EXCHANGES.join(', ')}</code>`,
].join('\n');

/** Splits command arguments, ignoring blank and whitespace-only input. */
export function parseArgs(ctx: Context): string[] {
  const raw = typeof ctx.match === 'string' ? ctx.match.trim() : '';
  return raw ? raw.split(/\s+/).filter(Boolean).slice(0, 20) : [];
}

async function replyHtml(ctx: Context, html: string, keyboard?: InlineKeyboard): Promise<void> {
  await ctx.reply(html, {
    parse_mode: 'HTML',
    reply_markup: keyboard,
  });
}

type Handler = (ctx: Context) => Promise<void>;

/**
 * Wraps a handler so validation errors become a friendly usage reply and
 * upstream failures reply with a short notice instead of failing silently.
 */
function guarded(usage: string, handler: Handler, onError?: (error: unknown) => void): Handler {
  return async (ctx) => {
    try {
      await handler(ctx);
    } catch (err) {
      if (err instanceof ValidationError) {
        await replyHtml(ctx, `${escapeHtml(err.message)}\nUsage: ${usage}`);
        return;
      }
      onError?.(err);
      const message = err instanceof Error ? err.message : String(err);
      await replyHtml(ctx, `Request failed: <code>${escapeHtml(message.slice(0, 200))}</code>`);
    }
  };
}

export function registerCryptoCommands(
  bot: Bot,
  alerts: HyperliquidAlertWatcher,
  options: CryptoBotOptions = {},
): void {
  const testnet = Boolean(options.testnet);
  const onError = options.onError;

  bot.command(['start', 'help'], async (ctx) => {
    await replyHtml(ctx, HELP_TEXT, QUICK_MENU);
  });

  bot.command(
    'price',
    guarded('<code>/price BTC [exchange]</code>', async (ctx) => {
      const [rawSymbol = 'BTC', rawEx = 'hyperliquid'] = parseArgs(ctx);
      const symbol = validateSymbol(rawSymbol);
      const exchange = parseExchangeId(rawEx);
      await replyHtml(ctx, formatTickerHtml(await fetchTicker(exchange, symbol)));
    }, onError),
  );

  bot.command(
    'compare',
    guarded('<code>/compare BTC</code>', async (ctx) => {
      const [rawSymbol = 'BTC'] = parseArgs(ctx);
      const symbol = validateSymbol(rawSymbol);
      await replyHtml(ctx, formatCompareHtml(await compareTickers(symbol)));
    }, onError),
  );

  bot.command(
    'depth',
    guarded(`<code>/depth ETH [exchange] [1-${MAX_TELEGRAM_DEPTH}]</code>`, async (ctx) => {
      const [rawSymbol = 'BTC', rawEx = 'hyperliquid', rawLevels = '5'] = parseArgs(ctx);
      const symbol = validateSymbol(rawSymbol);
      const exchange = parseExchangeId(rawEx);
      const levels = validateDepth(rawLevels, 1, MAX_TELEGRAM_DEPTH);
      const book = await fetchExchangeOrderBook(exchange, symbol, levels);
      await replyHtml(ctx, formatOrderBookHtml(book, levels));
    }, onError),
  );

  bot.command(
    'funding',
    guarded('<code>/funding [BTC ETH SOL]</code>', async (ctx) => {
      const coins = Array.from(new Set(parseArgs(ctx).slice(0, 10).map((c) => validateSymbol(c))));
      const rows = await fetchHyperliquidFunding(coins.length > 0 ? coins : undefined, 10, testnet);
      await replyHtml(ctx, formatFundingHtml(rows));
    }, onError),
  );

  bot.command(
    'wallet',
    guarded('<code>/wallet 0xYour40HexCharAddress</code>', async (ctx) => {
      const [rawAddress] = parseArgs(ctx);
      const address = validateWalletAddress(rawAddress);
      await replyHtml(ctx, formatWalletHtml(await fetchHyperliquidWallet(address, testnet)));
    }, onError),
  );

  bot.command(
    'alert',
    guarded('<code>/alert BTC above 100000</code> or <code>/alert ETH below 2500</code>', async (ctx) => {
      const [rawCoin, rawDir, rawPrice] = parseArgs(ctx);
      const coin = validateSymbol(rawCoin);
      const direction = validateAlertDirection(rawDir);
      const targetPrice = validateTargetPrice(rawPrice);
      const chatId = ctx.chat?.id;
      if (chatId === undefined) return;
      const alert = await alerts.addAlert(chatId, coin, direction, targetPrice);
      await replyHtml(
        ctx,
        `Alert <code>${alert.id}</code> armed: <b>${escapeHtml(alert.coin)}-PERP</b> ${alert.direction} ${alert.targetPrice} (Hyperliquid WebSocket).`,
      );
    }, onError),
  );

  bot.command('alerts', async (ctx) => {
    const chatId = ctx.chat?.id;
    if (chatId === undefined) return;
    await replyHtml(ctx, formatAlertsHtml(alerts.listAlerts(chatId)));
  });

  bot.command('unalert', async (ctx) => {
    const [rawId] = parseArgs(ctx);
    const chatId = ctx.chat?.id;
    const id = rawId?.toUpperCase();
    if (!id || chatId === undefined || !/^A\d{1,9}$/.test(id)) {
      await replyHtml(ctx, 'Usage: <code>/unalert A1</code>');
      return;
    }
    const removed = alerts.removeAlert(id, chatId);
    await replyHtml(
      ctx,
      removed ? `Removed alert <code>${id}</code>.` : `Alert <code>${id}</code> not found.`,
    );
  });

  bot.callbackQuery(/^cmd:compare:([A-Za-z0-9]{1,20})$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    await guarded('<code>/compare BTC</code>', async (c) => {
      await replyHtml(c, formatCompareHtml(await compareTickers(validateSymbol(ctx.match[1]))));
    }, onError)(ctx);
  });

  bot.callbackQuery('cmd:funding:top', async (ctx) => {
    await ctx.answerCallbackQuery();
    await guarded('<code>/funding</code>', async (c) => {
      await replyHtml(c, formatFundingHtml(await fetchHyperliquidFunding(undefined, 10, testnet)));
    }, onError)(ctx);
  });

  bot.callbackQuery(/^cmd:depth:([A-Za-z0-9]{1,20}):([a-z]+)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    const ex = ctx.match[2];
    if (!isExchangeId(ex)) return;
    await guarded('<code>/depth ETH</code>', async (c) => {
      await replyHtml(c, formatOrderBookHtml(await fetchExchangeOrderBook(ex, validateSymbol(ctx.match[1]), 5), 5));
    }, onError)(ctx);
  });

  bot.callbackQuery(/^cmd:price:([A-Za-z0-9]{1,20}):([a-z]+)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    const ex = ctx.match[2];
    if (!isExchangeId(ex)) return;
    await guarded('<code>/price BTC</code>', async (c) => {
      await replyHtml(c, formatTickerHtml(await fetchTicker(ex, validateSymbol(ctx.match[1]))));
    }, onError)(ctx);
  });

  bot.catch((err) => {
    onError?.(err.error);
  });
}

export function createCryptoTelegramBot(
  token: string,
  options: CryptoBotOptions = {},
): CryptoBotHandle {
  if (typeof token !== 'string' || token.trim() === '') {
    throw new Error('A Telegram bot token is required');
  }
  const bot = new Bot(token.trim());
  const alerts = new HyperliquidAlertWatcher({
    testnet: options.testnet,
    onTrigger: async (triggered) => {
      await bot.api.sendMessage(triggered.chatId, formatTriggeredAlertHtml(triggered), {
        parse_mode: 'HTML',
      });
    },
    onError: options.onError,
  });

  registerCryptoCommands(bot, alerts, options);

  let stopping: Promise<void> | null = null;
  return {
    bot,
    alerts,
    stop: () => {
      if (!stopping) {
        stopping = (async () => {
          alerts.clearAlerts();
          alerts.close();
          if (bot.isRunning()) await bot.stop();
        })();
      }
      return stopping;
    },
  };
}
