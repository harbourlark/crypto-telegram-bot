import {
  RestClient,
  WebsocketClient,
  type AllMidsResponse,
  type PerpPosition,
  type WebsocketMessageEvent,
} from '@siebly/hyperliquid-api';
import { normalizeBase } from './exchanges.js';
import type {
  AlertDirection,
  HyperliquidFundingRow,
  HyperliquidWalletOverview,
  HyperliquidWalletPosition,
  PriceAlert,
  TriggeredPriceAlert,
} from './types.js';

function toNum(value: string | null | undefined): number {
  if (value === null || value === undefined || value === '') return 0;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function toNullableNum(value: string | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function isValidEvmAddress(address: string): boolean {
  return /^0x[a-fA-F0-9]{40}$/.test(address.trim());
}

/**
 * Fetches live Hyperliquid perpetual funding rates, mark/oracle prices,
 * open interest, and 24h notional volume via @siebly/hyperliquid-api.
 */
export async function fetchHyperliquidFunding(
  coins?: string[],
  limit = 10,
  testnet = false,
): Promise<HyperliquidFundingRow[]> {
  const client = new RestClient({ testnet });
  const [meta, contexts] = await client.getPerpAssetContexts();
  const wanted =
    coins && coins.length > 0 ? new Set(coins.map((c) => normalizeBase(c))) : null;

  const rows: HyperliquidFundingRow[] = [];
  for (let i = 0; i < meta.universe.length; i++) {
    const asset = meta.universe[i];
    const ctx = contexts[i];
    if (!asset || !ctx) continue;
    if (wanted && !wanted.has(asset.name.toUpperCase())) continue;

    const fundingRate1h = Number(ctx.funding);
    rows.push({
      coin: asset.name,
      markPrice: Number(ctx.markPx),
      oraclePrice: Number(ctx.oraclePx),
      midPrice: ctx.midPx ? Number(ctx.midPx) : null,
      fundingRate1h,
      fundingRateAnnualisedPct: Math.round(fundingRate1h * 24 * 365 * 100 * 100) / 100,
      openInterest: Number(ctx.openInterest),
      dayNotionalVolumeUsd: Math.round(Number(ctx.dayNtlVlm)),
    });
  }

  rows.sort((a, b) => b.dayNotionalVolumeUsd - a.dayNotionalVolumeUsd);
  return rows.slice(0, limit);
}

function normalizePosition(pos: PerpPosition, mids: AllMidsResponse): HyperliquidWalletPosition {
  const szi = toNum(pos.szi);
  return {
    coin: pos.coin,
    side: szi >= 0 ? 'LONG' : 'SHORT',
    size: Math.abs(szi),
    entryPx: toNullableNum(pos.entryPx),
    markPx: toNullableNum(mids[pos.coin]),
    positionValue: toNum(pos.positionValue),
    unrealizedPnl: toNum(pos.unrealizedPnl),
    returnOnEquityPct: toNum(pos.returnOnEquity) * 100,
    leverage: `${pos.leverage.value}x ${pos.leverage.type}`,
    liquidationPx: toNullableNum(pos.liquidationPx),
  };
}

/**
 * Fetches a read-only Hyperliquid perpetual account overview (equity,
 * open positions, margin used, open order count) for any 0x address.
 */
export async function fetchHyperliquidWallet(
  address: string,
  testnet = false,
): Promise<HyperliquidWalletOverview> {
  const user = address.trim();
  if (!isValidEvmAddress(user)) {
    throw new Error(`Invalid EVM address: ${address}`);
  }

  const client = new RestClient({ testnet });
  const [summary, mids, openOrders] = await Promise.all([
    client.getPerpAccountSummary({ user }),
    client.getAllMids(),
    client.getOpenOrders({ user }),
  ]);

  const positions = summary.assetPositions
    .map((ap) => normalizePosition(ap.position, mids))
    .filter((p) => p.size > 0)
    .sort((a, b) => b.positionValue - a.positionValue);

  return {
    address: user,
    network: testnet ? 'testnet' : 'mainnet',
    accountValue: toNum(summary.marginSummary.accountValue),
    totalNotional: toNum(summary.marginSummary.totalNtlPos),
    totalMarginUsed: toNum(summary.marginSummary.totalMarginUsed),
    withdrawable: toNum(summary.withdrawable),
    openOrderCount: openOrders.length,
    positions,
  };
}

export interface AlertWatcherOptions {
  testnet?: boolean;
  onTrigger: (alert: TriggeredPriceAlert) => void | Promise<void>;
  onError?: (error: unknown) => void;
}

/**
 * Watches live Hyperliquid allMids updates over WebSocket and triggers
 * registered one-shot price alerts when a coin crosses its target price.
 */
export class HyperliquidAlertWatcher {
  private readonly testnet: boolean;
  private readonly onTrigger: (alert: TriggeredPriceAlert) => void | Promise<void>;
  private readonly onError?: (error: unknown) => void;
  private readonly alerts = new Map<string, PriceAlert>();
  private ws: WebsocketClient | null = null;
  private nextId = 1;

  constructor(options: AlertWatcherOptions) {
    this.testnet = Boolean(options.testnet);
    this.onTrigger = options.onTrigger;
    this.onError = options.onError;
  }

  async addAlert(
    chatId: number,
    rawCoin: string,
    direction: AlertDirection,
    targetPrice: number,
  ): Promise<PriceAlert> {
    if (!Number.isFinite(targetPrice) || targetPrice <= 0) {
      throw new Error('Target price must be a positive number');
    }
    const coin = normalizeBase(rawCoin);
    const id = `A${this.nextId++}`;
    const alert: PriceAlert = {
      id,
      chatId,
      coin,
      direction,
      targetPrice,
      createdAt: new Date().toISOString(),
    };
    this.alerts.set(id, alert);
    await this.ensureConnected();
    return alert;
  }

  listAlerts(chatId?: number): PriceAlert[] {
    const all = Array.from(this.alerts.values());
    return chatId === undefined ? all : all.filter((a) => a.chatId === chatId);
  }

  removeAlert(id: string, chatId?: number): boolean {
    const existing = this.alerts.get(id);
    if (!existing) return false;
    if (chatId !== undefined && existing.chatId !== chatId) return false;
    this.alerts.delete(id);
    if (this.alerts.size === 0) {
      this.close();
    }
    return true;
  }

  private async ensureConnected(): Promise<void> {
    if (this.ws) return;
    const client = new WebsocketClient({ testnet: this.testnet });
    this.ws = client;

    client.on('message', (event: WebsocketMessageEvent) => {
      if (event.channel !== 'allMids') return;
      const mids = event.data.mids;
      this.evaluateMids(mids);
    });

    client.on('exception', (err: unknown) => {
      this.onError?.(err);
    });

    await client.subscribe({ type: 'allMids' });
  }

  private evaluateMids(mids: Record<string, string>): void {
    for (const alert of Array.from(this.alerts.values())) {
      const raw = mids[alert.coin];
      if (!raw) continue;
      const price = Number(raw);
      if (!Number.isFinite(price)) continue;

      const hit =
        (alert.direction === 'above' && price >= alert.targetPrice) ||
        (alert.direction === 'below' && price <= alert.targetPrice);

      if (!hit) continue;

      this.alerts.delete(alert.id);
      const triggered: TriggeredPriceAlert = {
        ...alert,
        observedPrice: price,
        triggeredAt: new Date().toISOString(),
      };
      void Promise.resolve(this.onTrigger(triggered)).catch((err: unknown) => {
        this.onError?.(err);
      });
    }

    if (this.alerts.size === 0) {
      this.close();
    }
  }

  close(): void {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}
