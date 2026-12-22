import type {
  CompareTickersResult,
  ExchangeId,
  HyperliquidFundingRow,
  HyperliquidWalletOverview,
  NormalizedOrderBook,
  PriceAlert,
} from './types.js';

export interface VenueMetric {
  exchange: ExchangeId;
  value: number;
}

export interface ComparisonSummary {
  symbol: string;
  exchangeCount: number;
  errorCount: number;
  tightestSpread: VenueMetric | null;
  lowestAsk: VenueMetric | null;
  highestBid: VenueMetric | null;
  fastestExchange: VenueMetric | null;
  medianMid: number | null;
  /** Basis points between the highest best bid and lowest best ask across venues (positive when crossed). */
  crossExchangeEdgeBps: number | null;
  /** Basis points between the highest and lowest mid price across venues. */
  midDispersionBps: number | null;
}

export interface OrderBookDepthSummary {
  exchange: ExchangeId;
  market: string;
  symbol: string;
  levelsUsed: number;
  bestBid: number;
  bestAsk: number;
  midPrice: number;
  spreadBps: number;
  bidNotionalUsd: number;
  askNotionalUsd: number;
  totalNotionalUsd: number;
  /** Order book notional imbalance in [-1, 1]: positive means heavier bid depth. */
  imbalanceRatio: number;
}

export interface FundingExtreme {
  coin: string;
  fundingRate1h: number;
  fundingRateAnnualisedPct: number;
}

export interface FundingSummary {
  count: number;
  averageAnnualisedPct: number | null;
  highestPositive: FundingExtreme | null;
  mostNegative: FundingExtreme | null;
  totalDayNotionalVolumeUsd: number;
  positiveCount: number;
  negativeCount: number;
}

export interface AlertEvaluation {
  alertId: string;
  coin: string;
  triggered: boolean;
  observedPrice: number;
  targetPrice: number;
  /** Signed absolute difference: observedPrice - targetPrice. */
  distanceAbs: number;
  /** Signed percentage difference relative to targetPrice. */
  distancePct: number;
}

export interface WalletRiskSummary {
  address: string;
  network: 'mainnet' | 'testnet';
  accountValue: number;
  marginUtilisationPct: number;
  grossNotionalUsd: number;
  netExposureUsd: number;
  totalUnrealizedPnl: number;
  longCount: number;
  shortCount: number;
  /** Smallest percentage move to a position's liquidation price, or null if no liquidation prices are set. */
  closestLiquidationDistancePct: number | null;
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function median(sorted: readonly number[]): number | null {
  if (sorted.length === 0) return null;
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Computes cross-exchange spread, best bid/ask, dispersion, and latency summary from a compareTickers result. */
export function summariseComparison(result: CompareTickersResult): ComparisonSummary {
  const tickers = result.tickers;
  if (tickers.length === 0) {
    return {
      symbol: result.symbol,
      exchangeCount: 0,
      errorCount: result.errors.length,
      tightestSpread: null,
      lowestAsk: null,
      highestBid: null,
      fastestExchange: null,
      medianMid: null,
      crossExchangeEdgeBps: null,
      midDispersionBps: null,
    };
  }

  let tightest = tickers[0];
  let lowestAsk = tickers[0];
  let highestBid = tickers[0];
  let fastest = tickers[0];

  for (const t of tickers) {
    if (t.spreadBps < tightest.spreadBps) tightest = t;
    if (t.bestAsk < lowestAsk.bestAsk) lowestAsk = t;
    if (t.bestBid > highestBid.bestBid) highestBid = t;
    if (t.latencyMs < fastest.latencyMs) fastest = t;
  }

  const mids = tickers.map((t) => t.midPrice).sort((a, b) => a - b);
  const med = median(mids);
  const minMid = mids[0];
  const maxMid = mids[mids.length - 1];
  const midDispersionBps = minMid > 0 ? roundTo(((maxMid - minMid) / minMid) * 10_000, 2) : null;
  const crossExchangeEdgeBps =
    lowestAsk.bestAsk > 0 ? roundTo(((highestBid.bestBid - lowestAsk.bestAsk) / lowestAsk.bestAsk) * 10_000, 2) : null;

  return {
    symbol: result.symbol,
    exchangeCount: tickers.length,
    errorCount: result.errors.length,
    tightestSpread: { exchange: tightest.exchange, value: roundTo(tightest.spreadBps, 2) },
    lowestAsk: { exchange: lowestAsk.exchange, value: lowestAsk.bestAsk },
    highestBid: { exchange: highestBid.exchange, value: highestBid.bestBid },
    fastestExchange: { exchange: fastest.exchange, value: fastest.latencyMs },
    medianMid: med === null ? null : roundTo(med, 6),
    crossExchangeEdgeBps,
    midDispersionBps,
  };
}

/** Computes top-N bid/ask USD notional depth, spread, and notional imbalance from a normalised order book. */
export function summariseOrderBookDepth(book: NormalizedOrderBook, levels = 5): OrderBookDepthSummary {
  const safeLevels = Number.isInteger(levels) && levels > 0 ? levels : 5;
  const bids = book.bids.slice(0, safeLevels);
  const asks = book.asks.slice(0, safeLevels);
  const bestBid = bids[0]?.price ?? 0;
  const bestAsk = asks[0]?.price ?? 0;
  const midPrice = bestBid > 0 && bestAsk > 0 ? (bestBid + bestAsk) / 2 : 0;
  const spreadBps = midPrice > 0 ? roundTo(((bestAsk - bestBid) / midPrice) * 10_000, 2) : 0;

  let bidNotionalUsd = 0;
  for (const level of bids) {
    bidNotionalUsd += level.price * level.size;
  }
  let askNotionalUsd = 0;
  for (const level of asks) {
    askNotionalUsd += level.price * level.size;
  }
  const totalNotionalUsd = bidNotionalUsd + askNotionalUsd;
  const imbalanceRatio = totalNotionalUsd > 0 ? roundTo((bidNotionalUsd - askNotionalUsd) / totalNotionalUsd, 4) : 0;

  return {
    exchange: book.exchange,
    market: book.market,
    symbol: book.symbol,
    levelsUsed: Math.max(bids.length, asks.length),
    bestBid,
    bestAsk,
    midPrice,
    spreadBps,
    bidNotionalUsd: roundTo(bidNotionalUsd, 2),
    askNotionalUsd: roundTo(askNotionalUsd, 2),
    totalNotionalUsd: roundTo(totalNotionalUsd, 2),
    imbalanceRatio,
  };
}

/** Summarises Hyperliquid perpetual funding rows into average APR, extremes, and total 24h notional volume. */
export function summariseFundingRows(rows: readonly HyperliquidFundingRow[]): FundingSummary {
  if (rows.length === 0) {
    return {
      count: 0,
      averageAnnualisedPct: null,
      highestPositive: null,
      mostNegative: null,
      totalDayNotionalVolumeUsd: 0,
      positiveCount: 0,
      negativeCount: 0,
    };
  }

  let sumApr = 0;
  let totalVol = 0;
  let positiveCount = 0;
  let negativeCount = 0;
  let highestPositive: FundingExtreme | null = null;
  let mostNegative: FundingExtreme | null = null;

  for (const row of rows) {
    sumApr += row.fundingRateAnnualisedPct;
    totalVol += row.dayNotionalVolumeUsd;
    if (row.fundingRate1h > 0) {
      positiveCount++;
      if (!highestPositive || row.fundingRateAnnualisedPct > highestPositive.fundingRateAnnualisedPct) {
        highestPositive = {
          coin: row.coin,
          fundingRate1h: row.fundingRate1h,
          fundingRateAnnualisedPct: roundTo(row.fundingRateAnnualisedPct, 2),
        };
      }
    } else if (row.fundingRate1h < 0) {
      negativeCount++;
      if (!mostNegative || row.fundingRateAnnualisedPct < mostNegative.fundingRateAnnualisedPct) {
        mostNegative = {
          coin: row.coin,
          fundingRate1h: row.fundingRate1h,
          fundingRateAnnualisedPct: roundTo(row.fundingRateAnnualisedPct, 2),
        };
      }
    }
  }

  return {
    count: rows.length,
    averageAnnualisedPct: roundTo(sumApr / rows.length, 2),
    highestPositive,
    mostNegative,
    totalDayNotionalVolumeUsd: roundTo(totalVol, 2),
    positiveCount,
    negativeCount,
  };
}

/** Purely evaluates whether a price alert triggers at a given observed price and its distance from target. */
export function evaluatePriceAlert(alert: PriceAlert, observedPrice: number): AlertEvaluation {
  const triggered =
    alert.direction === 'above' ? observedPrice >= alert.targetPrice : observedPrice <= alert.targetPrice;
  const distanceAbs = roundTo(observedPrice - alert.targetPrice, 6);
  const distancePct =
    alert.targetPrice > 0 ? roundTo(((observedPrice - alert.targetPrice) / alert.targetPrice) * 100, 4) : 0;

  return {
    alertId: alert.id,
    coin: alert.coin,
    triggered,
    observedPrice,
    targetPrice: alert.targetPrice,
    distanceAbs,
    distancePct,
  };
}

/** Summarises read-only Hyperliquid wallet margin utilisation, net directional exposure, and liquidation proximity. */
export function summariseWalletRisk(overview: HyperliquidWalletOverview): WalletRiskSummary {
  let grossNotionalUsd = 0;
  let netExposureUsd = 0;
  let totalUnrealizedPnl = 0;
  let longCount = 0;
  let shortCount = 0;
  let closestLiq: number | null = null;

  for (const pos of overview.positions) {
    const absValue = Math.abs(pos.positionValue);
    grossNotionalUsd += absValue;
    if (pos.side === 'LONG') {
      longCount++;
      netExposureUsd += absValue;
    } else {
      shortCount++;
      netExposureUsd -= absValue;
    }
    totalUnrealizedPnl += pos.unrealizedPnl;

    if (pos.markPx !== null && pos.markPx > 0 && pos.liquidationPx !== null && pos.liquidationPx > 0) {
      const distPct = Math.abs(pos.markPx - pos.liquidationPx) / pos.markPx * 100;
      if (closestLiq === null || distPct < closestLiq) {
        closestLiq = distPct;
      }
    }
  }

  const marginUtilisationPct =
    overview.accountValue > 0 ? roundTo((overview.totalMarginUsed / overview.accountValue) * 100, 2) : 0;

  return {
    address: overview.address,
    network: overview.network,
    accountValue: roundTo(overview.accountValue, 2),
    marginUtilisationPct,
    grossNotionalUsd: roundTo(grossNotionalUsd, 2),
    netExposureUsd: roundTo(netExposureUsd, 2),
    totalUnrealizedPnl: roundTo(totalUnrealizedPnl, 2),
    longCount,
    shortCount,
    closestLiquidationDistancePct: closestLiq === null ? null : roundTo(closestLiq, 2),
  };
}
