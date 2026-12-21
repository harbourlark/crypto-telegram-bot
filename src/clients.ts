import { RestClient as HyperliquidClient } from '@siebly/hyperliquid-api';
import { MainClient as BinanceClient } from 'binance';
import { RestClientV5 as BybitClient } from 'bybit-api';
import { RestClient as OkxClient } from 'okx-api';
import { RestClientV2 as BitgetClient } from 'bitget-api';
import { SpotClient as KucoinSpotClient } from 'kucoin-api';
import { RestClient as GateClient } from 'gateio-api';
import { CBAdvancedTradeClient } from 'coinbase-api';
import { SpotClient as KrakenSpotClient } from '@siebly/kraken-api';
import { SpotClient as HtxSpotClient } from '@siebly/htx-api';
import type { ExchangeId } from './types.js';

/** The public (keyless) Siebly SDK REST client used for each supported exchange. */
export interface PublicClientMap {
  hyperliquid: HyperliquidClient;
  binance: BinanceClient;
  bybit: BybitClient;
  okx: OkxClient;
  bitget: BitgetClient;
  kucoin: KucoinSpotClient;
  gateio: GateClient;
  coinbase: CBAdvancedTradeClient;
  kraken: KrakenSpotClient;
  htx: HtxSpotClient;
}

const factories: { [K in ExchangeId]: () => PublicClientMap[K] } = {
  hyperliquid: () => new HyperliquidClient(),
  binance: () => new BinanceClient(),
  bybit: () => new BybitClient(),
  okx: () => new OkxClient(),
  bitget: () => new BitgetClient(),
  kucoin: () => new KucoinSpotClient(),
  gateio: () => new GateClient(),
  coinbase: () => new CBAdvancedTradeClient(),
  kraken: () => new KrakenSpotClient(),
  htx: () => new HtxSpotClient(),
};

let publicCache: Partial<PublicClientMap> = {};
let hyperliquidTestnetClient: HyperliquidClient | null = null;

/**
 * Returns a lazily created, cached public REST client for an exchange.
 * The same instance is reused for every call, so connection pools and
 * SDK metadata caches are shared instead of rebuilt per request.
 */
export function getPublicClient<E extends ExchangeId>(exchange: E): PublicClientMap[E] {
  const existing = publicCache[exchange];
  if (existing) return existing;
  const created = factories[exchange]();
  publicCache[exchange] = created;
  return created;
}

/** Returns a cached Hyperliquid REST client for mainnet (default) or testnet. */
export function getHyperliquidClient(testnet = false): HyperliquidClient {
  if (!testnet) return getPublicClient('hyperliquid');
  if (!hyperliquidTestnetClient) {
    hyperliquidTestnetClient = new HyperliquidClient({ testnet: true });
  }
  return hyperliquidTestnetClient;
}

/** Drops every cached client, so the next call creates fresh instances. */
export function clearClientCache(): void {
  publicCache = {};
  hyperliquidTestnetClient = null;
}
