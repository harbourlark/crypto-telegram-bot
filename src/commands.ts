import { Bot, InlineKeyboard, type Context } from 'grammy';
import {
  compareTickers,
  fetchExchangeOrderBook,
  fetchTicker,
  isExchangeId,
} from './exchanges.js';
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
  isValidEvmAddress,
} from './hyperliquid.js';
import { ALL_EXCHANGES, type AlertDirection, type ExchangeId } from './types.js';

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

function parseArgs(ctx: Context): string[] {
  const raw = typeof ctx.match === 'string' ? ctx.match.trim() : '';
  return raw ? raw.split(/\s+/) : [];
}

async function replyHtml(ctx: Context, html: string, keyboard?: InlineKeyboard): Promise<void> {
  await ctx.reply(html, {
    parse_mode: 'HTML',
    reply_markup: keyboard,
  });
}

export function registerCryptoCommands(
  bot: Bot,
  alerts: HyperliquidAlertWatcher,
  options: CryptoBotOptions = {},
): void {
  const testnet = Boolean(options.testnet);

  bot.command(['start', 'help'], async (ctx) => {
    await replyHtml(ctx, HELP_TEXT, QUICK_MENU);
  });

  bot.command('price', async (ctx) => {
    const [symbol = 'BTC', rawEx = 'hyperliquid'] = parseArgs(ctx);
    const exLower = rawEx.toLowerCase();
    if (!isExchangeId(exLower)) {
      await replyHtml(
        ctx,
        `Unknown exchange <code>${escapeHtml(rawEx)}</code>. Choose one of: ${ALL_EXCHANGES.join(', ')}`,
      );
      return;
    }
    const ticker = await fetchTicker(exLower, symbol);
    await replyHtml(ctx, formatTickerHtml(ticker));
  });

  bot.command('compare', async (ctx) => {
    const [symbol = 'BTC'] = parseArgs(ctx);
    const result = await compareTickers(symbol);
    await replyHtml(ctx, formatCompareHtml(result));
  });

  bot.command('depth', async (ctx) => {
    const [symbol = 'BTC', rawEx = 'hyperliquid', rawLevels = '5'] = parseArgs(ctx);
    const exLower = rawEx.toLowerCase();
    if (!isExchangeId(exLower)) {
      await replyHtml(
        ctx,
        `Unknown exchange <code>${escapeHtml(rawEx)}</code>. Choose one of: ${ALL_EXCHANGES.join(', ')}`,
      );
      return;
    }
    const levels = Math.min(Math.max(Number.parseInt(rawLevels, 10) || 5, 1), 15);
    const book = await fetchExchangeOrderBook(exLower, symbol, levels);
    await replyHtml(ctx, formatOrderBookHtml(book, levels));
  });

  bot.command('funding', async (ctx) => {
    const coins = parseArgs(ctx);
    const rows = await fetchHyperliquidFunding(coins.length > 0 ? coins : undefined, 10, testnet);
    await replyHtml(ctx, formatFundingHtml(rows));
  });

  bot.command('wallet', async (ctx) => {
    const [address] = parseArgs(ctx);
    if (!address || !isValidEvmAddress(address)) {
      await replyHtml(ctx, 'Usage: <code>/wallet 0xYour40HexCharAddress</code>');
      return;
    }
    const overview = await fetchHyperliquidWallet(address, testnet);
    await replyHtml(ctx, formatWalletHtml(overview));
  });

  bot.command('alert', async (ctx) => {
    const [coin, rawDir, rawPrice] = parseArgs(ctx);
    const dir = rawDir?.toLowerCase();
    const targetPrice = Number(rawPrice);
    if (
      !coin ||
      (dir !== 'above' && dir !== 'below') ||
      !Number.isFinite(targetPrice) ||
      targetPrice <= 0
    ) {
      await replyHtml(ctx, 'Usage: <code>/alert BTC above 100000</code> or <code>/alert ETH below 2500</code>');
      return;
    }
    const chatId = ctx.chat?.id;
    if (chatId === undefined) return;
    const alert = await alerts.addAlert(chatId, coin, dir as AlertDirection, targetPrice);
    await replyHtml(
      ctx,
      `Alert <code>${alert.id}</code> armed: <b>${escapeHtml(alert.coin)}-PERP</b> ${alert.direction} ${alert.targetPrice} (Hyperliquid WebSocket).`,
    );
  });

  bot.command('alerts', async (ctx) => {
    const chatId = ctx.chat?.id;
    if (chatId === undefined) return;
    await replyHtml(ctx, formatAlertsHtml(alerts.listAlerts(chatId)));
  });

  bot.command('unalert', async (ctx) => {
    const [id] = parseArgs(ctx);
    const chatId = ctx.chat?.id;
    if (!id || chatId === undefined) {
      await replyHtml(ctx, 'Usage: <code>/unalert A1</code>');
      return;
    }
    const removed = alerts.removeAlert(id.toUpperCase(), chatId);
    await replyHtml(
      ctx,
      removed ? `Removed alert <code>${escapeHtml(id.toUpperCase())}</code>.` : `Alert <code>${escapeHtml(id)}</code> not found.`,
    );
  });

  bot.callbackQuery(/^cmd:compare:([A-Za-z0-9]+)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    const symbol = ctx.match[1];
    const result = await compareTickers(symbol);
    await replyHtml(ctx, formatCompareHtml(result));
  });

  bot.callbackQuery('cmd:funding:top', async (ctx) => {
    await ctx.answerCallbackQuery();
    const rows = await fetchHyperliquidFunding(undefined, 10, testnet);
    await replyHtml(ctx, formatFundingHtml(rows));
  });

  bot.callbackQuery(/^cmd:depth:([A-Za-z0-9]+):([a-z]+)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    const symbol = ctx.match[1];
    const ex = ctx.match[2] as ExchangeId;
    if (!isExchangeId(ex)) return;
    const book = await fetchExchangeOrderBook(ex, symbol, 5);
    await replyHtml(ctx, formatOrderBookHtml(book, 5));
  });

  bot.callbackQuery(/^cmd:price:([A-Za-z0-9]+):([a-z]+)$/, async (ctx) => {
    await ctx.answerCallbackQuery();
    const symbol = ctx.match[1];
    const ex = ctx.match[2] as ExchangeId;
    if (!isExchangeId(ex)) return;
    const ticker = await fetchTicker(ex, symbol);
    await replyHtml(ctx, formatTickerHtml(ticker));
  });

  bot.catch((err) => {
    options.onError?.(err.error);
  });
}

export function createCryptoTelegramBot(
  token: string,
  options: CryptoBotOptions = {},
): CryptoBotHandle {
  const bot = new Bot(token);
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

  return {
    bot,
    alerts,
    stop: async () => {
      alerts.close();
      await bot.stop();
    },
  };
}
