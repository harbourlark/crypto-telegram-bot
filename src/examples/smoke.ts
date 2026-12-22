/**
 * Zero-key live mainnet smoke test. No Telegram token or exchange API keys needed.
 * Run with: npm run smoke
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  ALL_EXCHANGES,
  HyperliquidAlertWatcher,
  ValidationError,
  clearClientCache,
  compareTickers,
  evaluatePriceAlert,
  formatComparisonSummaryHtml,
  formatOrderBookSummaryHtml,
  formatWalletRiskHtml,
  summariseComparison,
  summariseFundingRows,
  summariseOrderBookDepth,
  summariseWalletRisk,
  createCryptoTelegramBot,
  dedupeExchanges,
  fetchExchangeOrderBook,
  fetchHyperliquidFunding,
  fetchHyperliquidWallet,
  fetchTicker,
  getHyperliquidClient,
  getPublicClient,
  parseExchangeId,
  validateDepth,
  validateSymbol,
  validateTargetPrice,
  validateWalletAddress,
} from '../index.js';
import type { ExchangeId, TriggeredPriceAlert } from '../types.js';

const HLP_VAULT_ADDRESS = '0xdfc24b077bc1425ad1dea75bcb6f8158e10df303';
const CLI_PATH = fileURLToPath(new URL('../cli.js', import.meta.url));

let passed = 0;
let failed = 0;

async function check(name: string, fn: () => void | Promise<void>): Promise<void> {
  try {
    await fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL  ${name}:`, err instanceof Error ? err.message : err);
  }
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function expectValidationError(fn: () => unknown): Promise<void> {
  try {
    await fn();
  } catch (err) {
    if (err instanceof ValidationError) return;
    throw new Error(`Expected ValidationError, got ${String(err)}`);
  }
  throw new Error('Expected ValidationError, but call succeeded');
}

function runCliProcess(args: string[]) {
  const env = { ...process.env };
  delete env.TELEGRAM_BOT_TOKEN;
  return spawnSync(process.execPath, [CLI_PATH, ...args], { encoding: 'utf8', env, timeout: 15_000 });
}

async function main() {
  console.log('Client cache');
  await check('getPublicClient reuses one instance per exchange', () => {
    for (const ex of ALL_EXCHANGES) {
      assert(getPublicClient(ex) === getPublicClient(ex), `${ex} client not cached`);
    }
    assert(getHyperliquidClient() === getPublicClient('hyperliquid'), 'mainnet Hyperliquid client differs');
    assert(getHyperliquidClient(true) === getHyperliquidClient(true), 'testnet client not cached');
    assert(getHyperliquidClient(true) !== getHyperliquidClient(false), 'testnet and mainnet share a client');
  });
  await check('clearClientCache creates fresh instances', () => {
    const before = getPublicClient('binance');
    clearClientCache();
    assert(getPublicClient('binance') !== before, 'cache was not cleared');
  });

  console.log('CLI');
  await check('--help exits 0 with usage', () => {
    const res = runCliProcess(['--help']);
    assert(res.status === 0 && res.stdout.includes('Usage:'), `status=${res.status}`);
  });
  await check('--version prints package version', () => {
    const res = runCliProcess(['--version']);
    assert(res.status === 0 && /^\d+\.\d+\.\d+/.test(res.stdout.trim()), `got "${res.stdout.trim()}"`);
  });
  await check('invalid argument exits 2', () => {
    const res = runCliProcess(['--definitely-not-a-flag']);
    assert(res.status === 2 && res.stderr.includes('Unknown argument'), `status=${res.status}`);
  });
  await check('missing token exits 1 without starting', () => {
    const res = runCliProcess([]);
    assert(res.status === 1 && res.stderr.includes('TELEGRAM_BOT_TOKEN'), `status=${res.status}`);
  });

  console.log('Validation');
  await check('symbols normalise and reject junk', async () => {
    assert(validateSymbol(' btc-usdt ') === 'BTC', 'btc-usdt should normalise to BTC');
    assert(validateSymbol('ETHPERP') === 'ETH', 'ETHPERP should normalise to ETH');
    for (const bad of ['', '   ', 'BTC/../x', '<script>', 'A'.repeat(30)]) {
      await expectValidationError(() => validateSymbol(bad));
    }
  });
  await check('unknown exchanges rejected cleanly', async () => {
    assert(parseExchangeId(' Binance ') === 'binance', 'case-insensitive parse failed');
    await expectValidationError(() => parseExchangeId('notanexchange'));
    await expectValidationError(() => fetchExchangeOrderBook('nope' as ExchangeId, 'BTC'));
    await expectValidationError(() => compareTickers('BTC', ['binance', 'nope' as ExchangeId]));
  });
  await check('exchange lists de-duplicate', () => {
    const out = dedupeExchanges(['binance', 'BINANCE', 'okx', 'binance', 'okx']);
    assert(out.length === 2 && out[0] === 'binance' && out[1] === 'okx', JSON.stringify(out));
  });
  await check('depth bounds enforced', async () => {
    assert(validateDepth('5') === 5, 'depth 5 should pass');
    for (const bad of [0, -1, 101, 2.5, Number.NaN, 'abc']) {
      await expectValidationError(() => validateDepth(bad));
    }
    await expectValidationError(() => fetchExchangeOrderBook('hyperliquid', 'BTC', 0));
  });
  await check('wallet addresses validated', async () => {
    assert(validateWalletAddress(` ${HLP_VAULT_ADDRESS} `) === HLP_VAULT_ADDRESS, 'trim failed');
    await expectValidationError(() => validateWalletAddress('0x123'));
    await expectValidationError(() => fetchHyperliquidWallet('not-an-address'));
  });
  await check('alert target prices must be positive finite', async () => {
    assert(validateTargetPrice('100,000') === 100000, 'comma price should parse');
    for (const bad of [0, -5, Number.POSITIVE_INFINITY, Number.NaN, 'abc', '']) {
      await expectValidationError(() => validateTargetPrice(bad));
    }
    const watcher = new HyperliquidAlertWatcher({ onTrigger: () => undefined });
    await expectValidationError(() => watcher.addAlert(1, 'BTC', 'above', -1));
    assert(!watcher.isActive && watcher.size === 0, 'rejected alert must not open a socket');
  });

  console.log('Live mainnet market data');
  await check('10/10 exchanges compare BTC', async () => {
    const cmp = await compareTickers('BTC', [...ALL_EXCHANGES, 'binance']);
    if (cmp.errors.length > 0) console.log('    errors:', cmp.errors);
    assert(cmp.tickers.length === 10, `${cmp.tickers.length}/10 exchanges ok`);
    assert(new Set(cmp.tickers.map((t) => t.exchange)).size === 10, 'duplicate exchange in results');
    const cmpSummary = summariseComparison(cmp);
    assert(cmpSummary.exchangeCount === 10 && cmpSummary.tightestSpread !== null && cmpSummary.medianMid !== null, 'comparison summary failed');
    assert(formatComparisonSummaryHtml(cmpSummary).includes('BTC Market Summary'), 'comparison summary HTML failed');
    console.log(`    ${cmp.tickers.length}/10 ok, tightest: ${cmpSummary.tightestSpread.exchange} ${cmpSummary.tightestSpread.value} bps, dispersion: ${cmpSummary.midDispersionBps} bps`);
  });
  for (const ex of ALL_EXCHANGES) {
    await check(`${ex} live ETH ticker`, async () => {
      const t = await fetchTicker(ex, 'ETH');
      assert(t.bestBid > 0 && t.bestAsk >= t.bestBid, `bad book bid=${t.bestBid} ask=${t.bestAsk}`);
    });
  }
  await check('Hyperliquid ETH depth (5 levels)', async () => {
    const book = await fetchExchangeOrderBook('hyperliquid', 'ETH', 5);
    assert(book.bids.length === 5 && book.asks.length === 5, 'expected 5 levels a side');
    const depthSummary = summariseOrderBookDepth(book, 5);
    assert(depthSummary.totalNotionalUsd > 0 && depthSummary.imbalanceRatio >= -1 && depthSummary.imbalanceRatio <= 1, 'depth summary invalid');
    assert(formatOrderBookSummaryHtml(depthSummary).includes('Depth Summary:'), 'depth summary HTML failed');
  });
  await check('Hyperliquid funding BTC ETH SOL', async () => {
    const rows = await fetchHyperliquidFunding(['BTC', 'eth', 'SOL'], 5);
    assert(rows.length === 3, `expected 3 rows, got ${rows.length}`);
    const fundingSummary = summariseFundingRows(rows);
    assert(fundingSummary.count === 3 && fundingSummary.totalDayNotionalVolumeUsd > 0, 'funding summary invalid');
  });
  await check('Hyperliquid wallet lookup (HLP vault, read-only)', async () => {
    const w = await fetchHyperliquidWallet(HLP_VAULT_ADDRESS);
    assert(w.address === HLP_VAULT_ADDRESS && w.network === 'mainnet', 'unexpected wallet overview');
    assert(Number.isFinite(w.accountValue), 'accountValue not finite');
    const risk = summariseWalletRisk(w);
    assert(Number.isFinite(risk.marginUtilisationPct) && formatWalletRiskHtml(risk).includes('Wallet Risk'), 'wallet risk summary invalid');
    const evalRes = evaluatePriceAlert({ id: 'smoke', chatId: 1, coin: 'BTC', direction: 'above', targetPrice: 1, createdAt: new Date().toISOString() }, 100);
    assert(evalRes.triggered === true, 'evaluatePriceAlert failed');
  });

  console.log('Live Hyperliquid WebSocket alert');
  await check('allMids alert triggers and tears down cleanly', async () => {
    let resolveTrigger: (alert: TriggeredPriceAlert) => void = () => undefined;
    let rejectTrigger: (err: unknown) => void = () => undefined;
    const pending = new Promise<TriggeredPriceAlert>((resolve, reject) => {
      resolveTrigger = resolve;
      rejectTrigger = reject;
    });
    const w = new HyperliquidAlertWatcher({
      onTrigger: (alert) => resolveTrigger(alert),
      onError: (err) => rejectTrigger(err),
    });
    const timer = setTimeout(() => rejectTrigger(new Error('timed out waiting for allMids trigger')), 20_000);
    // Any live BTC mid above $1 triggers on the first allMids push
    await w.addAlert(999, 'BTC', 'above', 1);
    assert(w.isActive, 'socket should be open while an alert is armed');
    const triggered = await pending.finally(() => clearTimeout(timer));
    assert(triggered.observedPrice > 1, 'observed price too low');
    assert(!w.isActive && w.size === 0, 'socket should close once the last alert clears');
    w.close();
    w.close();
    console.log(`    ${triggered.coin} mid=${triggered.observedPrice}, socket closed, close() idempotent`);
  });

  console.log('grammY command dispatch');
  await check('commands dispatch, invalid args reply with usage', async () => {
    const sent: string[] = [];
    const handle = createCryptoTelegramBot('0:smoke-test-token');
    handle.bot.api.config.use(async (_prev, method, payload) => {
      if (method === 'getMe') {
        return {
          ok: true,
          result: { id: 42, is_bot: true, first_name: 'CryptoMarketBot', username: 'crypto_market_smoke_bot' },
        } as never;
      }
      const text =
        payload && typeof payload === 'object' && 'text' in payload && typeof payload.text === 'string'
          ? payload.text
          : '';
      sent.push(text);
      return {
        ok: true,
        result: { message_id: sent.length, date: Math.floor(Date.now() / 1000), chat: { id: 1001, type: 'private' }, text },
      } as never;
    });
    await handle.bot.init();

    const commands = [
      '/funding BTC ETH',
      '/depth ETH hyperliquid 3',
      '/price BTC binance',
      '/price BTC notanexchange',
      '/depth BTC hyperliquid 999',
      '/alert BTC above -5',
      '/wallet 0xnope',
      '/unalert ',
    ];
    let updateId = 1;
    for (const text of commands) {
      const cmdLength = text.split(' ')[0].length;
      await handle.bot.handleUpdate({
        update_id: updateId++,
        message: {
          message_id: updateId,
          date: Math.floor(Date.now() / 1000),
          chat: { id: 1001, type: 'private', first_name: 'Smoke' },
          from: { id: 1001, is_bot: false, first_name: 'Smoke' },
          text,
          entities: [{ offset: 0, length: cmdLength, type: 'bot_command' }],
        },
      });
    }
    await handle.stop();
    await handle.stop();

    assert(sent.length === commands.length, `expected ${commands.length} replies, got ${sent.length}`);
    assert(sent[0].includes('BTC') && sent[1].includes('ETH') && sent[2].includes('BTC'), 'live replies missing data');
    assert(sent[3].includes('Unknown exchange'), 'unknown exchange not rejected');
    assert(sent[4].includes('Depth must be'), 'depth bound not enforced');
    assert(sent[5].includes('Target price'), 'negative price not rejected');
    assert(sent[6].includes('Wallet address'), 'bad wallet not rejected');
    assert(sent[7].includes('Usage'), 'blank unalert not handled');
    assert(!handle.alerts.isActive, 'alert socket left open after stop');
    console.log(`    ${commands.length} commands dispatched, ${sent.length} HTML replies captured`);
  });

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) {
    console.error('SMOKE FAILED');
    process.exit(1);
  }
  console.log('ALL SMOKE CHECKS PASSED.');
  process.exit(0);
}

main().catch((err) => {
  console.error('SMOKE FAILED:', err);
  process.exit(1);
});
