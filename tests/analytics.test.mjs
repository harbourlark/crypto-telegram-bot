import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluatePriceAlert,
  summariseComparison,
  summariseFundingRows,
  summariseOrderBookDepth,
  summariseWalletRisk,
} from '../dist/analytics.js';
import {
  formatComparisonSummaryHtml,
  formatOrderBookSummaryHtml,
  formatWalletRiskHtml,
} from '../dist/index.js';

describe('crypto-telegram-bot/analytics', () => {
  it('summarises multi-exchange comparison results and handles empty results', () => {
    const empty = summariseComparison({ symbol: 'BTC', tickers: [], errors: [{ exchange: 'htx', message: 'timeout' }] });
    assert.equal(empty.exchangeCount, 0);
    assert.equal(empty.errorCount, 1);
    assert.equal(empty.tightestSpread, null);
    assert.equal(empty.medianMid, null);
    assert.match(formatComparisonSummaryHtml(empty), /No exchange quotes available/);

    const summary = summariseComparison({
      symbol: 'BTC',
      tickers: [
        { exchange: 'hyperliquid', market: 'BTC-PERP', symbol: 'BTC', bestBid: 100000, bestAsk: 100010, midPrice: 100005, spreadBps: 1.0, latencyMs: 42 },
        { exchange: 'binance', market: 'BTCUSDT', symbol: 'BTC', bestBid: 100020, bestAsk: 100025, midPrice: 100022.5, spreadBps: 0.5, latencyMs: 65 },
        { exchange: 'okx', market: 'BTC-USDT', symbol: 'BTC', bestBid: 99990, bestAsk: 100010, midPrice: 100000, spreadBps: 2.0, latencyMs: 30 },
      ],
      errors: [],
    });

    assert.equal(summary.exchangeCount, 3);
    assert.equal(summary.tightestSpread?.exchange, 'binance');
    assert.equal(summary.highestBid?.exchange, 'binance');
    assert.equal(summary.lowestAsk?.exchange, 'hyperliquid');
    assert.equal(summary.fastestExchange?.exchange, 'okx');
    assert.equal(summary.medianMid, 100005);
    assert.equal(summary.crossExchangeEdgeBps, 1.0);
    assert.equal(summary.midDispersionBps, 2.25);

    const html = formatComparisonSummaryHtml(summary);
    assert.match(html, /BTC Market Summary/);
    assert.ok(html.includes('binance (0.50 bps)'));
    assert.ok(html.includes('okx (30 ms)'));
  });

  it('computes order book USD notional depth and imbalance ratio', () => {
    const summary = summariseOrderBookDepth(
      {
        exchange: 'hyperliquid',
        market: 'ETH-PERP',
        symbol: 'ETH',
        bids: [
          { price: 3000, size: 10 },
          { price: 2999, size: 10 },
        ],
        asks: [
          { price: 3003, size: 5 },
          { price: 3004, size: 5 },
        ],
        latencyMs: 35,
        timestampMs: 1_700_000_000_000,
      },
      2,
    );

    assert.equal(summary.levelsUsed, 2);
    assert.equal(summary.bestBid, 3000);
    assert.equal(summary.bestAsk, 3003);
    assert.equal(summary.midPrice, 3001.5);
    assert.equal(summary.bidNotionalUsd, 59990);
    assert.equal(summary.askNotionalUsd, 30035);
    assert.equal(summary.totalNotionalUsd, 90025);
    assert.ok(summary.imbalanceRatio > 0.3 && summary.imbalanceRatio < 0.35);

    const html = formatOrderBookSummaryHtml(summary);
    assert.match(html, /Depth Summary: HYPERLIQUID ETH-PERP/);
    assert.match(html, /bid-heavy/);
  });

  it('summarises Hyperliquid funding rows and identifies positive and negative extremes', () => {
    const empty = summariseFundingRows([]);
    assert.equal(empty.count, 0);
    assert.equal(empty.averageAnnualisedPct, null);

    const summary = summariseFundingRows([
      { coin: 'BTC', markPrice: 100000, oraclePrice: 100000, midPrice: 100000, fundingRate1h: 0.0001, fundingRateAnnualisedPct: 87.6, openInterest: 1000, dayNotionalVolumeUsd: 500_000_000 },
      { coin: 'ETH', markPrice: 3000, oraclePrice: 3000, midPrice: 3000, fundingRate1h: -0.00005, fundingRateAnnualisedPct: -43.8, openInterest: 5000, dayNotionalVolumeUsd: 250_000_000 },
      { coin: 'SOL', markPrice: 200, oraclePrice: 200, midPrice: 200, fundingRate1h: 0.00002, fundingRateAnnualisedPct: 17.52, openInterest: 10000, dayNotionalVolumeUsd: 100_000_000 },
    ]);

    assert.equal(summary.count, 3);
    assert.equal(summary.positiveCount, 2);
    assert.equal(summary.negativeCount, 1);
    assert.equal(summary.highestPositive?.coin, 'BTC');
    assert.equal(summary.mostNegative?.coin, 'ETH');
    assert.equal(summary.totalDayNotionalVolumeUsd, 850_000_000);
    assert.equal(summary.averageAnnualisedPct, 20.44);
  });

  it('evaluates above and below price alerts deterministically', () => {
    const above = { id: 'a1', chatId: 1, coin: 'BTC', direction: 'above', targetPrice: 100000, createdAt: '2026-12-22T00:00:00Z' };
    const evalNotHit = evaluatePriceAlert(above, 99500);
    assert.equal(evalNotHit.triggered, false);
    assert.equal(evalNotHit.distanceAbs, -500);
    assert.equal(evalNotHit.distancePct, -0.5);

    const evalHit = evaluatePriceAlert(above, 100500);
    assert.equal(evalHit.triggered, true);
    assert.equal(evalHit.distancePct, 0.5);

    const below = { id: 'a2', chatId: 1, coin: 'ETH', direction: 'below', targetPrice: 3000, createdAt: '2026-12-22T00:00:00Z' };
    assert.equal(evaluatePriceAlert(below, 3000).triggered, true);
    assert.equal(evaluatePriceAlert(below, 3010).triggered, false);
  });

  it('summarises Hyperliquid wallet margin utilisation, exposure, and liquidation proximity', () => {
    const summary = summariseWalletRisk({
      address: '0xdfc24b077bc1425ad1dea75bcb6f8158e10df303',
      network: 'mainnet',
      accountValue: 100_000,
      totalNotional: 150_000,
      totalMarginUsed: 25_000,
      withdrawable: 75_000,
      openOrderCount: 4,
      positions: [
        { coin: 'BTC', side: 'LONG', size: 1, entryPx: 95000, markPx: 100000, positionValue: 100_000, unrealizedPnl: 5000, returnOnEquityPct: 25, leverage: '5x cross', liquidationPx: 80000 },
        { coin: 'ETH', side: 'SHORT', size: 16.6667, entryPx: 3100, markPx: 3000, positionValue: 50_000, unrealizedPnl: 1666.67, returnOnEquityPct: 16.67, leverage: '5x cross', liquidationPx: 3300 },
      ],
    });

    assert.equal(summary.marginUtilisationPct, 25);
    assert.equal(summary.grossNotionalUsd, 150_000);
    assert.equal(summary.netExposureUsd, 50_000);
    assert.equal(summary.totalUnrealizedPnl, 6666.67);
    assert.equal(summary.longCount, 1);
    assert.equal(summary.shortCount, 1);
    assert.equal(summary.closestLiquidationDistancePct, 10);

    const html = formatWalletRiskHtml(summary);
    assert.ok(html.includes('Wallet Risk (mainnet)'));
    assert.ok(html.includes('25.00%'));
    assert.ok(html.includes('10.00%'));
  });
});
