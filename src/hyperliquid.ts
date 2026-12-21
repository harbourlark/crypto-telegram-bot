import {
  WebsocketClient,
  type AllMidsResponse,
  type PerpPosition,
  type WebsocketMessageEvent,
} from '@siebly/hyperliquid-api';
import { getHyperliquidClient } from './clients.js';
import {
  MAX_FUNDING_LIMIT,
  isValidEvmAddress,
  validateAlertDirection,
  validateDepth,
  validateSymbol,
  validateTargetPrice,
  validateWalletAddress,
} from './validation.js';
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

export { isValidEvmAddress };

/**
 * Fetches live Hyperliquid perpetual funding rates, mark/oracle prices,
 * open interest, and 24h notional volume via @siebly/hyperliquid-api.
 */
export async function fetchHyperliquidFunding(
  coins?: string[],
  limit = 10,
  testnet = false,
): Promise<HyperliquidFundingRow[]> {
  const safeLimit = validateDepth(limit, 1, MAX_FUNDING_LIMIT);
  const wanted =
    coins && coins.length > 0 ? new Set(coins.map((c) => validateSymbol(c))) : null;
  const client = getHyperliquidClient(testnet);
  const [meta, contexts] = await client.getPerpAssetContexts();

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
  return rows.slice(0, safeLimit);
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
  const user = validateWalletAddress(address);
  const client = getHyperliquidClient(testnet);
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
    if (!Number.isSafeInteger(chatId)) {
      throw new Error('chatId must be an integer');
    }
    const coin = validateSymbol(rawCoin);
    const dir = validateAlertDirection(direction);
    const price = validateTargetPrice(targetPrice);
    const id = `A${this.nextId++}`;
    const alert: PriceAlert = {
      id,
      chatId,
      coin,
      direction: dir,
      targetPrice: price,
      createdAt: new Date().toISOString(),
    };
    this.alerts.set(id, alert);
    try {
      await this.ensureConnected();
    } catch (err) {
      this.alerts.delete(id);
      if (this.alerts.size === 0) this.close();
      throw err;
    }
    return alert;
  }

  listAlerts(chatId?: number): PriceAlert[] {
    const all = Array.from(this.alerts.values());
    return chatId === undefined ? all : all.filter((a) => a.chatId === chatId);
  }

  removeAlert(id: string, chatId?: number): boolean {
    const key = typeof id === 'string' ? id.trim().toUpperCase() : '';
    const existing = this.alerts.get(key);
    if (!existing) return false;
    if (chatId !== undefined && existing.chatId !== chatId) return false;
    this.alerts.delete(key);
    if (this.alerts.size === 0) {
      this.close();
    }
    return true;
  }

  /** Removes every alert (optionally only for one chat) and closes the socket when none remain. */
  clearAlerts(chatId?: number): number {
    let removed = 0;
    for (const alert of Array.from(this.alerts.values())) {
      if (chatId === undefined || alert.chatId === chatId) {
        this.alerts.delete(alert.id);
        removed++;
      }
    }
    if (this.alerts.size === 0) this.close();
    return removed;
  }

  /** True while a Hyperliquid allMids WebSocket client is open or connecting. */
  get isActive(): boolean {
    return this.ws !== null;
  }

  get size(): number {
    return this.alerts.size;
  }

  private async ensureConnected(): Promise<void> {
    if (this.ws) return;
    const client = new WebsocketClient({ testnet: this.testnet });
    this.ws = client;

    client.on('message', (event: WebsocketMessageEvent) => {
      if (this.ws !== client) return;
      if (event.channel !== 'allMids') return;
      this.evaluateMids(event.data.mids);
    });

    client.on('exception', (err: unknown) => {
      if (this.ws !== client) return;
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
      void Promise.resolve()
        .then(() => this.onTrigger(triggered))
        .catch((err: unknown) => {
          this.onError?.(err);
        });
    }

    if (this.alerts.size === 0) {
      this.close();
    }
  }

  /**
   * Closes the allMids WebSocket. Idempotent: safe to call repeatedly, from
   * signal handlers, after the last alert clears, or when the bot stops.
   */
  close(): void {
    const client = this.ws;
    if (!client) return;
    this.ws = null;
    try {
      client.closeAll();
    } catch (err) {
      this.onError?.(err);
    }
  }
}
