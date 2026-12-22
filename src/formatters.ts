import type {
  CompareTickersResult,
  ExchangeTicker,
  HyperliquidFundingRow,
  HyperliquidWalletOverview,
  NormalizedOrderBook,
  PriceAlert,
  TriggeredPriceAlert,
} from './types.js';
import type { ComparisonSummary, OrderBookDepthSummary, WalletRiskSummary } from './analytics.js';

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function fmtPrice(n: number): string {
  if (n >= 1000) return n.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (n >= 1) return n.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
  return n.toPrecision(5);
}

function fmtUsd(n: number): string {
  const abs = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (abs >= 1_000_000_000) return `${sign}$${(abs / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(1)}K`;
  return `${sign}$${abs.toFixed(2)}`;
}

export function formatTickerHtml(ticker: ExchangeTicker): string {
  const lines = [
    `<b>${escapeHtml(ticker.exchange.toUpperCase())} ${escapeHtml(ticker.market)}</b>`,
    '<pre>',
    `Bid    : ${fmtPrice(ticker.bestBid)}`,
    `Ask    : ${fmtPrice(ticker.bestAsk)}`,
    `Mid    : ${fmtPrice(ticker.midPrice)}`,
    `Spread : ${ticker.spreadBps.toFixed(2)} bps`,
    `Latency: ${ticker.latencyMs} ms`,
    '</pre>',
  ];
  return lines.join('\n');
}

export function formatCompareHtml(result: CompareTickersResult): string {
  const header = `Exchange     Mid Price     Spread(bps)  ms`;
  const rows = result.tickers.map((t) => {
    const ex = t.exchange.padEnd(12);
    const mid = fmtPrice(t.midPrice).padStart(11);
    const spr = t.spreadBps.toFixed(2).padStart(11);
    const ms = String(t.latencyMs).padStart(4);
    return `${ex} ${mid}  ${spr}  ${ms}`;
  });

  const parts = [
    `<b>${escapeHtml(result.symbol)} across ${result.tickers.length} exchanges</b>`,
    '<pre>',
    header,
    '-'.repeat(header.length),
    ...rows,
    '</pre>',
  ];

  if (result.errors.length > 0) {
    const failed = result.errors.map((e) => e.exchange).join(', ');
    parts.push(`Unavailable: ${escapeHtml(failed)}`);
  }

  return parts.join('\n');
}

export function formatOrderBookHtml(book: NormalizedOrderBook, levels = 5): string {
  const asks = book.asks.slice(0, levels).reverse();
  const bids = book.bids.slice(0, levels);
  const bestBid = book.bids[0]?.price ?? 0;
  const bestAsk = book.asks[0]?.price ?? 0;
  const mid = bestBid > 0 && bestAsk > 0 ? (bestBid + bestAsk) / 2 : 0;
  const spreadBps = mid > 0 ? ((bestAsk - bestBid) / mid) * 10_000 : 0;

  const lines: string[] = [
    `Side   Price         Size          Notional`,
    '-'.repeat(45),
    ...asks.map(
      (l) =>
        `ASK    ${fmtPrice(l.price).padStart(11)}   ${l.size.toFixed(4).padStart(10)}   ${fmtUsd(l.price * l.size).padStart(9)}`,
    ),
    `--- spread ${spreadBps.toFixed(2)} bps | mid ${fmtPrice(mid)} ---`,
    ...bids.map(
      (l) =>
        `BID    ${fmtPrice(l.price).padStart(11)}   ${l.size.toFixed(4).padStart(10)}   ${fmtUsd(l.price * l.size).padStart(9)}`,
    ),
  ];

  return [
    `<b>L2 Order Book: ${escapeHtml(book.exchange.toUpperCase())} ${escapeHtml(book.market)}</b>`,
    '<pre>',
    ...lines,
    '</pre>',
  ].join('\n');
}

export function formatFundingHtml(rows: HyperliquidFundingRow[]): string {
  if (rows.length === 0) {
    return 'No matching Hyperliquid perpetual markets found.';
  }
  const header = 'Coin    Mark Price    1h%       APR%     24h Vol';
  const lines = rows.map((r) => {
    const coin = r.coin.padEnd(7);
    const mark = fmtPrice(r.markPrice).padStart(10);
    const f1h = `${(r.fundingRate1h * 100).toFixed(4)}%`.padStart(9);
    const apr = `${r.fundingRateAnnualisedPct >= 0 ? '+' : ''}${r.fundingRateAnnualisedPct.toFixed(1)}%`.padStart(8);
    const vol = fmtUsd(r.dayNotionalVolumeUsd).padStart(9);
    return `${coin} ${mark} ${f1h} ${apr} ${vol}`;
  });

  return [
    '<b>Hyperliquid Perpetual Funding</b>',
    '<pre>',
    header,
    '-'.repeat(header.length),
    ...lines,
    '</pre>',
  ].join('\n');
}

export function formatWalletHtml(overview: HyperliquidWalletOverview): string {
  const shortAddr = `${overview.address.slice(0, 6)}...${overview.address.slice(-4)}`;
  const summaryLines = [
    `Equity      : ${fmtUsd(overview.accountValue)}`,
    `Notional    : ${fmtUsd(overview.totalNotional)}`,
    `Margin Used : ${fmtUsd(overview.totalMarginUsed)}`,
    `Withdrawable: ${fmtUsd(overview.withdrawable)}`,
    `Open Orders : ${overview.openOrderCount}`,
  ];

  const posLines =
    overview.positions.length === 0
      ? ['No open perpetual positions.']
      : [
          'Coin    Side   Value       uPnL        Lev',
          '-'.repeat(44),
          ...overview.positions.slice(0, 10).map((p) => {
            const coin = p.coin.padEnd(7);
            const side = p.side.padEnd(6);
            const val = fmtUsd(p.positionValue).padStart(10);
            const pnl = fmtUsd(p.unrealizedPnl).padStart(10);
            const lev = p.leverage.slice(0, 10).padStart(8);
            return `${coin} ${side} ${val} ${pnl} ${lev}`;
          }),
        ];

  return [
    `<b>Hyperliquid Wallet (${escapeHtml(overview.network)}) ${escapeHtml(shortAddr)}</b>`,
    '<pre>',
    ...summaryLines,
    '',
    ...posLines,
    '</pre>',
  ].join('\n');
}

export function formatAlertsHtml(alerts: PriceAlert[]): string {
  if (alerts.length === 0) {
    return 'No active alerts for this chat. Add one with <code>/alert BTC above 100000</code>.';
  }
  const lines = alerts.map(
    (a) => `${a.id}  ${a.coin.padEnd(6)} ${a.direction.padEnd(5)} ${fmtPrice(a.targetPrice)}`,
  );
  return ['<b>Active Hyperliquid Price Alerts</b>', '<pre>', ...lines, '</pre>'].join('\n');
}

export function formatTriggeredAlertHtml(alert: TriggeredPriceAlert): string {
  return [
    `<b>Hyperliquid Price Alert Triggered (${escapeHtml(alert.id)})</b>`,
    '<pre>',
    `Coin     : ${alert.coin}-PERP`,
    `Rule     : ${alert.direction} ${fmtPrice(alert.targetPrice)}`,
    `Live Mid : ${fmtPrice(alert.observedPrice)}`,
    '</pre>',
  ].join('\n');
}

export function formatComparisonSummaryHtml(summary: ComparisonSummary): string {
  if (summary.exchangeCount === 0) {
    return `<b>${escapeHtml(summary.symbol)} comparison summary</b>\nNo exchange quotes available.`;
  }
  const lines = [
    `Venues     : ${summary.exchangeCount} ok / ${summary.errorCount} unavailable`,
    `Median Mid : ${summary.medianMid !== null ? fmtPrice(summary.medianMid) : 'n/a'}`,
    `Tightest   : ${summary.tightestSpread ? `${summary.tightestSpread.exchange} (${summary.tightestSpread.value.toFixed(2)} bps)` : 'n/a'}`,
    `Best Bid   : ${summary.highestBid ? `${summary.highestBid.exchange} (${fmtPrice(summary.highestBid.value)})` : 'n/a'}`,
    `Best Ask   : ${summary.lowestAsk ? `${summary.lowestAsk.exchange} (${fmtPrice(summary.lowestAsk.value)})` : 'n/a'}`,
    `Dispersion : ${summary.midDispersionBps !== null ? `${summary.midDispersionBps.toFixed(2)} bps` : 'n/a'}`,
    `Fastest    : ${summary.fastestExchange ? `${summary.fastestExchange.exchange} (${summary.fastestExchange.value} ms)` : 'n/a'}`,
  ];
  return [
    `<b>${escapeHtml(summary.symbol)} Market Summary</b>`,
    '<pre>',
    ...lines,
    '</pre>',
  ].join('\n');
}

export function formatOrderBookSummaryHtml(summary: OrderBookDepthSummary): string {
  const bias =
    summary.imbalanceRatio > 0.05 ? 'bid-heavy' : summary.imbalanceRatio < -0.05 ? 'ask-heavy' : 'balanced';
  const lines = [
    `Levels     : top ${summary.levelsUsed} per side`,
    `Mid / Spr  : ${fmtPrice(summary.midPrice)} (${summary.spreadBps.toFixed(2)} bps)`,
    `Bid Depth  : ${fmtUsd(summary.bidNotionalUsd)}`,
    `Ask Depth  : ${fmtUsd(summary.askNotionalUsd)}`,
    `Total Depth: ${fmtUsd(summary.totalNotionalUsd)}`,
    `Imbalance  : ${(summary.imbalanceRatio * 100).toFixed(1)}% (${bias})`,
  ];
  return [
    `<b>Depth Summary: ${escapeHtml(summary.exchange.toUpperCase())} ${escapeHtml(summary.market)}</b>`,
    '<pre>',
    ...lines,
    '</pre>',
  ].join('\n');
}

export function formatWalletRiskHtml(summary: WalletRiskSummary): string {
  const shortAddr = `${summary.address.slice(0, 6)}...${summary.address.slice(-4)}`;
  const lines = [
    `Equity      : ${fmtUsd(summary.accountValue)}`,
    `Margin Util : ${summary.marginUtilisationPct.toFixed(2)}%`,
    `Gross Exp   : ${fmtUsd(summary.grossNotionalUsd)}`,
    `Net Exp     : ${fmtUsd(summary.netExposureUsd)}`,
    `Unrealised  : ${fmtUsd(summary.totalUnrealizedPnl)}`,
    `Positions   : ${summary.longCount} long / ${summary.shortCount} short`,
    `Closest Liq : ${summary.closestLiquidationDistancePct !== null ? `${summary.closestLiquidationDistancePct.toFixed(2)}%` : 'n/a'}`,
  ];
  return [
    `<b>Wallet Risk (${escapeHtml(summary.network)}) ${escapeHtml(shortAddr)}</b>`,
    '<pre>',
    ...lines,
    '</pre>',
  ].join('\n');
}
