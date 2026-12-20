export type ExchangeId =
  | 'hyperliquid'
  | 'binance'
  | 'bybit'
  | 'okx'
  | 'bitget'
  | 'kucoin'
  | 'gateio'
  | 'coinbase'
  | 'kraken'
  | 'htx';

export const ALL_EXCHANGES: readonly ExchangeId[] = [
  'hyperliquid',
  'binance',
  'bybit',
  'okx',
  'bitget',
  'kucoin',
  'gateio',
  'coinbase',
  'kraken',
  'htx',
];

export interface ExchangeDescriptor {
  id: ExchangeId;
  name: string;
  sdk: string;
  marketFormat: string;
}

export interface BookLevel {
  price: number;
  size: number;
}

export interface NormalizedOrderBook {
  exchange: ExchangeId;
  market: string;
  symbol: string;
  bids: BookLevel[];
  asks: BookLevel[];
  latencyMs: number;
  timestampMs: number;
}

export interface ExchangeTicker {
  exchange: ExchangeId;
  market: string;
  symbol: string;
  bestBid: number;
  bestAsk: number;
  midPrice: number;
  spreadBps: number;
  latencyMs: number;
}

export interface CompareTickersResult {
  symbol: string;
  tickers: ExchangeTicker[];
  errors: Array<{ exchange: ExchangeId; message: string }>;
}

export interface HyperliquidFundingRow {
  coin: string;
  markPrice: number;
  oraclePrice: number;
  midPrice: number | null;
  fundingRate1h: number;
  fundingRateAnnualisedPct: number;
  openInterest: number;
  dayNotionalVolumeUsd: number;
}

export interface HyperliquidWalletPosition {
  coin: string;
  side: 'LONG' | 'SHORT';
  size: number;
  entryPx: number | null;
  markPx: number | null;
  positionValue: number;
  unrealizedPnl: number;
  returnOnEquityPct: number;
  leverage: string;
  liquidationPx: number | null;
}

export interface HyperliquidWalletOverview {
  address: string;
  network: 'mainnet' | 'testnet';
  accountValue: number;
  totalNotional: number;
  totalMarginUsed: number;
  withdrawable: number;
  openOrderCount: number;
  positions: HyperliquidWalletPosition[];
}

export type AlertDirection = 'above' | 'below';

export interface PriceAlert {
  id: string;
  chatId: number;
  coin: string;
  direction: AlertDirection;
  targetPrice: number;
  createdAt: string;
}

export interface TriggeredPriceAlert extends PriceAlert {
  observedPrice: number;
  triggeredAt: string;
}
