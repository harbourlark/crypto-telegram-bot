import {
  HyperliquidAlertWatcher,
  compareTickers,
  createCryptoTelegramBot,
  fetchExchangeOrderBook,
  fetchHyperliquidFunding,
  fetchHyperliquidWallet,
} from '../index.js';
import type { TriggeredPriceAlert } from '../types.js';

const HLP_VAULT_ADDRESS = '0xdfc24b077bc1425ad1dea75bcb6f8158e10df303';

async function main() {
  console.log('1) Live 10-exchange BTC comparison...');
  const cmp = await compareTickers('BTC');
  console.log(`   ${cmp.tickers.length}/10 exchanges ok`);
  if (cmp.errors.length > 0) {
    console.log('   Errors:', cmp.errors);
  }
  if (cmp.tickers.length < 10) {
    throw new Error(`Expected 10/10 exchanges, got ${cmp.tickers.length}/10`);
  }

  console.log('2) Live Hyperliquid ETH L2 order book...');
  const book = await fetchExchangeOrderBook('hyperliquid', 'ETH', 5);
  console.log(`   ETH-PERP bestBid=${book.bids[0]?.price} bestAsk=${book.asks[0]?.price} (${book.latencyMs}ms)`);

  console.log('3) Live Hyperliquid perpetual funding (BTC, ETH, SOL)...');
  const funding = await fetchHyperliquidFunding(['BTC', 'ETH', 'SOL'], 5);
  console.log(
    `   Returned ${funding.length} funding rows:`,
    funding.map((r) => `${r.coin}=${r.fundingRateAnnualisedPct}% APR`).join(', '),
  );
  if (funding.length !== 3) {
    throw new Error(`Expected 3 funding rows, got ${funding.length}`);
  }

  console.log('4) Live Hyperliquid wallet overview (read-only)...');
  const wallet = await fetchHyperliquidWallet(HLP_VAULT_ADDRESS);
  console.log(
    `   Equity=$${Math.round(wallet.accountValue).toLocaleString()} positions=${wallet.positions.length} openOrders=${wallet.openOrderCount}`,
  );

  console.log('5) Live Hyperliquid WebSocket price alert trigger test...');
  const triggered = await new Promise<TriggeredPriceAlert>((resolve, reject) => {
    const timer = setTimeout(() => {
      watcher.close();
      reject(new Error('Timed out waiting for Hyperliquid allMids alert trigger'));
    }, 15_000);

    const watcher = new HyperliquidAlertWatcher({
      onTrigger: (alert) => {
        clearTimeout(timer);
        watcher.close();
        resolve(alert);
      },
      onError: (err) => {
        clearTimeout(timer);
        watcher.close();
        reject(err);
      },
    });

    // Trigger immediately on the first live mainnet BTC mid price (> $1)
    void watcher.addAlert(999, 'BTC', 'above', 1).catch((err) => {
      clearTimeout(timer);
      watcher.close();
      reject(err);
    });
  });
  console.log(`   Alert ${triggered.id} triggered live: ${triggered.coin} mid=${triggered.observedPrice}`);

  console.log('6) grammY command dispatch dry-run (/funding BTC ETH, /depth ETH hyperliquid 3)...');
  const sentMessages: Array<{ method: string; text: string }> = [];
  const handle = createCryptoTelegramBot('0:smoke-test-token');
  handle.bot.api.config.use(async (_prev, method, payload) => {
    if (method === 'getMe') {
      return {
        ok: true,
        result: {
          id: 42,
          is_bot: true,
          first_name: 'CryptoMarketBot',
          username: 'crypto_market_smoke_bot',
        },
      } as never;
    }
    const text =
      payload && typeof payload === 'object' && 'text' in payload && typeof payload.text === 'string'
        ? payload.text
        : '';
    sentMessages.push({ method, text });
    return {
      ok: true,
      result: {
        message_id: sentMessages.length,
        date: Math.floor(Date.now() / 1000),
        chat: { id: 1001, type: 'private' as const },
        text,
      },
    } as never;
  });

  await handle.bot.init();

  await handle.bot.handleUpdate({
    update_id: 1,
    message: {
      message_id: 1,
      date: Math.floor(Date.now() / 1000),
      chat: { id: 1001, type: 'private', first_name: 'Smoke' },
      from: { id: 1001, is_bot: false, first_name: 'Smoke' },
      text: '/funding BTC ETH',
      entities: [{ offset: 0, length: 8, type: 'bot_command' }],
    },
  });

  await handle.bot.handleUpdate({
    update_id: 2,
    message: {
      message_id: 2,
      date: Math.floor(Date.now() / 1000),
      chat: { id: 1001, type: 'private', first_name: 'Smoke' },
      from: { id: 1001, is_bot: false, first_name: 'Smoke' },
      text: '/depth ETH hyperliquid 3',
      entities: [{ offset: 0, length: 6, type: 'bot_command' }],
    },
  });

  handle.alerts.close();
  console.log(`   grammY dispatched 2 commands -> ${sentMessages.length} Telegram HTML replies captured.`);
  if (sentMessages.length !== 2) {
    throw new Error(`Expected 2 Telegram replies, got ${sentMessages.length}`);
  }

  console.log('ALL SMOKE CHECKS PASSED.');
  process.exit(0);
}

main().catch((err) => {
  console.error('SMOKE FAILED:', err);
  process.exit(1);
});
