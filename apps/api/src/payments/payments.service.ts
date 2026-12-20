import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Prisma, type Order, type OrderKind } from '@prisma/client';
import { formatRupees, paiseToCoins, type CheckoutDto, type OrderDto } from '@testwise/shared';
import { createHash, randomBytes } from 'crypto';
import { toDataURL } from 'qrcode';
import { AppConfigService } from '../app-config/app-config.service';
import { AdaptiveScheduler, type ScheduleHint } from '../common/adaptive-scheduler';
import { AuditService, type AuditActor } from '../common/audit.service';
import { RedisService } from '../common/redis.service';
import { wakeBackgroundJob } from '../common/runtime-metrics';
import { WalletService } from '../wallet/wallet.service';
import { PrismaService } from '../common/prisma.service';
import { XpService } from '../engagement/engagement.services';
import { NotificationsService } from '../notifications/notifications.service';
import { whenVar } from '../notifications/vars';
import { Account, LedgerService, type AccountName } from './ledger.service';
import { MockProvider, PaytmProvider, RazorpayProvider, type PaymentProvider, type ProviderName, type WebhookOutcome } from './providers';

type Tx = Prisma.TransactionClient;

const orderInclude = { refunds: { orderBy: { createdAt: 'desc' } } } satisfies Prisma.OrderInclude;

function readUpiSnapshot(value: Prisma.JsonValue | null) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const { upiId, payeeName, reviewHours } = value;
  if (typeof upiId !== 'string' || typeof payeeName !== 'string' || typeof reviewHours !== 'number') return null;
  return { upiId, payeeName, reviewHours };
}

export function toOrderDto(o: Prisma.OrderGetPayload<{ include: typeof orderInclude }>): OrderDto {
  const snapshot = readUpiSnapshot(o.manualUpiSnapshot);
  return {
    id: o.id, receiptNo: o.receiptNo, kind: o.kind, descriptionEn: o.descriptionEn, amountPaise: o.amountPaise,
    discountPaise: o.discountPaise, couponCode: o.couponCode, status: o.status, provider: o.provider,
    providerPaymentId: o.providerPaymentId, paidAt: o.paidAt?.toISOString() ?? null, createdAt: o.createdAt.toISOString(),
    ...(snapshot && {
      manualUpi: {
        utr: o.manualUtr,
        submittedAt: o.manualSubmittedAt?.toISOString() ?? null,
        reviewedAt: o.manualReviewedAt?.toISOString() ?? null,
        reviewHours: snapshot.reviewHours,
        reason: o.manualReviewedAt && o.status === 'FAILED' ? o.failureReason : null,
      },
    }),
    refunds: o.refunds.map((r) => ({ id: r.id, amountPaise: r.amountPaise, status: r.status, reason: r.reason, createdAt: r.createdAt.toISOString() })),
  };
}

function receiptNo() {
  const d = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10).replace(/-/g, '');
  return `TW-${d}-${randomBytes(4).toString('hex').toUpperCase()}`;
}

@Injectable()
export class PaymentsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PaymentsService.name);
  private scheduler?: AdaptiveScheduler;
  readonly mock: MockProvider;
  private readonly providers: Record<ProviderName, PaymentProvider>;
  private razorpayConfig?: { keyId: string; keySecret: string; webhookSecret: string };

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfigService,
    private readonly audit: AuditService,
    private readonly ledger: LedgerService,
    private readonly notifications: NotificationsService,
    private readonly xp: XpService,
    private readonly redis: RedisService,
    private readonly wallet: WalletService,
  ) {
    const mockSecret = process.env.MOCK_WEBHOOK_SECRET ?? createHash('sha256').update(`mock:${process.env.JWT_ADMIN_SECRET ?? 'dev'}`).digest('hex');
    this.mock = new MockProvider(mockSecret);
    this.providers = { MOCK: this.mock, RAZORPAY: new RazorpayProvider(), PAYTM: new PaytmProvider() };
  }

  onModuleInit() {
    this.config.registerValidator('payments.gateway', (v) => {
      const cfg = v as { provider: ProviderName; razorpayKeyId?: string; razorpayKeySecret?: string; razorpayWebhookSecret?: string };
      if (cfg.provider === 'RAZORPAY') {
        const p = new RazorpayProvider({ keyId: cfg.razorpayKeyId ?? '', keySecret: cfg.razorpayKeySecret ?? '', webhookSecret: cfg.razorpayWebhookSecret ?? '' });
        return p.isConfigured() ? null : 'RAZORPAY is not configured on the server (missing API keys or webhook secret).';
      }
      const name = cfg.provider;
      return this.providers[name]?.isConfigured() ? null : `${name} is not configured on the server (missing API keys or integration).`;
    });
    if (process.env.NODE_ENV === 'test') return;
    this.scheduler = new AdaptiveScheduler({
      name: 'expire-orders',
      baseIntervalMs: 60_000,
      maxIdleIntervalMs: 1_800_000,
      initialDelayMs: 60_000,
      lockName: 'job:expire-orders',
      lockTtlMs: 60_000,
      wakeKey: 'expire-orders',
      redis: this.redis,
      run: () => this.expireOrdersScheduled(),
    });
    this.scheduler.start();
  }

  onModuleDestroy() {
    this.scheduler?.stop();
  }

  provider(name: string): PaymentProvider {
    const p = this.providers[name as ProviderName];
    if (!p) throw new NotFoundException('Unknown payment provider');
    return p;
  }

  private async razorpayProvider(): Promise<RazorpayProvider> {
    const gw = await this.config.get('payments.gateway');
    this.razorpayConfig = { keyId: gw.razorpayKeyId ?? '', keySecret: gw.razorpayKeySecret ?? '', webhookSecret: gw.razorpayWebhookSecret ?? '' };
    const rp = new RazorpayProvider(this.razorpayConfig);
    this.providers.RAZORPAY = rp;
    return rp;
  }

  async providerStatus() {
    const [rp, manual] = await Promise.all([this.razorpayProvider(), this.config.get('payments.manualUpi')]);
    return [
      ...(Object.keys(this.providers) as ProviderName[]).map((name) => ({
        name,
        configured: (name === 'RAZORPAY' ? rp : this.providers[name]).isConfigured(),
      })),
      { name: 'MANUAL_UPI', configured: manual.enabled },
    ];
  }

  private async activeTopUpMethod() {
    const gw = await this.config.get('payments.gateway');
    if (gw.provider === 'RAZORPAY') {
      const provider = await this.razorpayProvider();
      if (provider.isConfigured()) return { provider };
    }
    const manual = await this.config.get('payments.manualUpi');
    if (manual.enabled) {
      const { upiId, payeeName, reviewHours } = manual;
      return { manualUpi: { upiId, payeeName, reviewHours } };
    }
    if (gw.provider === 'MOCK' && process.env.NODE_ENV !== 'production') return { provider: this.mock };
    throw new ServiceUnavailableException('Online top-ups are unavailable. Check back later or contact support.');
  }

  // ------------------------------------------------------------- Coupons

  async quoteCoupon(code: string | null | undefined, kind: OrderKind, amountPaise: number) {
    if (!code) return { discountPaise: 0, coupon: null };
    if (kind === 'COIN_TOPUP') throw new BadRequestException('Coupons cannot be used for coin top-ups');
    const c = await this.prisma.coupon.findUnique({ where: { code } });
    const now = new Date();
    if (!c || !c.active || (c.startsAt && c.startsAt > now) || (c.endsAt && c.endsAt < now)) throw new BadRequestException('This coupon is not valid');
    if (c.maxUses != null && c.usedCount >= c.maxUses) throw new BadRequestException('This coupon has been fully used');
    if ((c.appliesTo === 'SERIES' && kind !== 'SERIES_PURCHASE') || (c.appliesTo === 'TOURNAMENT' && kind !== 'TOURNAMENT_ENTRY')) {
      throw new BadRequestException('This coupon does not apply here');
    }
    const discount = c.percentOff ? Math.round((amountPaise * c.percentOff) / 100) : Math.min(amountPaise, c.amountOffPaise ?? 0);
    return { discountPaise: Math.min(discount, amountPaise), coupon: c };
  }

  // ------------------------------------------------------------- Orders

  /**
   * Create (or return the existing) order for an idempotency key. Zero-amount orders
   * (e.g. 100% coupon) are marked paid immediately and fulfilled in the caller's transaction.
   */
  private readonly inflight = new Map<string, Promise<unknown>>();

  /**
   * Concurrent requests with the same idempotency key on this replica share ONE in-flight run. Each would otherwise hold a
   * pooled connection while blocked on the per-key advisory lock below; a client firing many parallel retries could then
   * starve the pool. Across replicas the advisory lock still serialises, so the loser reads the winner's order.
   */
  singleFlight<T>(key: string, run: () => Promise<T>): Promise<T> {
    const existing = this.inflight.get(key);
    if (existing) return existing as Promise<T>;
    const p = run().finally(() => this.inflight.delete(key));
    this.inflight.set(key, p);
    return p;
  }

  async createOrder(
    input: { userId: string; kind: OrderKind; refId: string; descriptionEn: string; amountPaise: number; couponCode?: string | null; idempotencyKey: string; purchaseSnapshot?: Prisma.InputJsonValue },
    tx: Tx,
  ): Promise<Order> {
    // Serialize concurrent requests carrying the same key (a client retry racing its original). Without this both pass the
    // check below, both call the payment provider (an orphaned payment link), and the loser fails on the unique key.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${input.idempotencyKey}, 0))`;
    const existing = await tx.order.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
    if (existing) {
      if (existing.userId !== input.userId || existing.refId !== input.refId || existing.kind !== input.kind) throw new ConflictException('Idempotency key reused for a different purchase');
      return existing;
    }
    const { discountPaise, coupon } = await this.quoteCoupon(input.couponCode, input.kind, input.amountPaise);
    const payable = input.amountPaise - discountPaise;
    const { orderExpiryMinutes } = await this.config.get('payments.policy');
    const user = await tx.user.findUniqueOrThrow({ where: { id: input.userId } });
    const rno = receiptNo();
    let provider = 'NONE';
    let providerOrderId: string | null = null;
    let checkoutUrl: string | null = null;
    let manualUpiSnapshot: Prisma.InputJsonValue | undefined;
    if (payable > 0) {
      const method = await this.activeTopUpMethod();
      if (method.manualUpi) {
        if (input.kind !== 'COIN_TOPUP') throw new ServiceUnavailableException('Manual UPI is available for coin top-ups only');
        provider = 'MANUAL_UPI';
        manualUpiSnapshot = method.manualUpi;
      } else {
        provider = method.provider.name;
        const created = await method.provider.createOrder({ receiptNo: rno, amountPaise: payable, description: input.descriptionEn, customer: { name: user.displayName, email: user.email } });
        providerOrderId = created.providerOrderId;
        checkoutUrl = created.checkoutUrl;
      }
    }
    if (coupon) {
      const claimed = await tx.coupon.updateMany({
        where: { id: coupon.id, ...(coupon.maxUses != null ? { usedCount: { lt: coupon.maxUses } } : {}) },
        data: { usedCount: { increment: 1 } },
      });
      if (!claimed.count) throw new ConflictException('This coupon has been fully used');
    }
    const createdOrder = await tx.order.create({
      data: {
        receiptNo: rno, userId: input.userId, kind: input.kind, refId: input.refId, descriptionEn: input.descriptionEn,
        purchaseSnapshot: input.purchaseSnapshot,
        manualUpiSnapshot,
        amountPaise: payable, discountPaise, couponCode: coupon?.code ?? null, provider, providerOrderId, checkoutUrl, idempotencyKey: input.idempotencyKey,
        status: payable > 0 ? 'CREATED' : 'PAID', paidAt: payable > 0 ? null : new Date(),
        expiresAt: new Date(Date.now() + orderExpiryMinutes * 60_000),
      },
    });
    if (createdOrder.status === 'CREATED') wakeBackgroundJob('expire-orders', this.redis);
    return createdOrder;
  }

  /**
   * Buy something with wallet coins. Prices are stored in rupees; the coin price is the rupee amount converted at the
   * wallet's coin value, rounded up. The order is created already PAID (provider COINS) so fulfilment, cancellation and
   * refunds work exactly as for gateway orders. Runs inside the caller's transaction: if the coins are not there, nothing is created.
   */
  async createCoinOrder(
    input: { userId: string; kind: OrderKind; refId: string; descriptionEn: string; amountPaise: number; couponCode?: string | null; idempotencyKey: string },
    tx: Tx,
  ): Promise<Order> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${input.idempotencyKey}, 0))`;
    const existing = await tx.order.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
    if (existing) {
      if (existing.userId !== input.userId || existing.refId !== input.refId || existing.kind !== input.kind) throw new ConflictException('Idempotency key reused for a different purchase');
      return existing;
    }
    const { discountPaise, coupon } = await this.quoteCoupon(input.couponCode, input.kind, input.amountPaise);
    const { coinValuePaise } = await this.wallet.settings();
    const coins = paiseToCoins(input.amountPaise - discountPaise, coinValuePaise);
    const payablePaise = coins * coinValuePaise;
    if (coupon) {
      const claimed = await tx.coupon.updateMany({
        where: { id: coupon.id, ...(coupon.maxUses != null ? { usedCount: { lt: coupon.maxUses } } : {}) },
        data: { usedCount: { increment: 1 } },
      });
      if (!claimed.count) throw new ConflictException('This coupon has been fully used');
    }
    const order = await tx.order.create({
      data: {
        receiptNo: receiptNo(), userId: input.userId, kind: input.kind, refId: input.refId, descriptionEn: input.descriptionEn,
        amountPaise: payablePaise, discountPaise, couponCode: coupon?.code ?? null, provider: coins > 0 ? 'COINS' : 'NONE', idempotencyKey: input.idempotencyKey,
        status: 'PAID', paidAt: new Date(), expiresAt: new Date(),
      },
    });
    if (coins === 0) return order;

    const split = await this.wallet.spendForOrder(tx, input.userId, order.id, coins, input.descriptionEn.slice(0, 120));
    let prize = 0;
    let tournamentId: string | null = null;
    if (input.kind === 'TOURNAMENT_ENTRY') {
      const reg = await tx.registration.findUnique({ where: { id: input.refId }, include: { tournament: true } });
      if (reg) {
        tournamentId = reg.tournamentId;
        if (reg.tournament.fundingSource === 'ENTRY_FEES') prize = payablePaise - Math.round((payablePaise * reg.tournament.platformFeePercent) / 100);
      }
    }
    await this.ledger.post(
      [
        { account: Account.COIN_LIABILITY_PURCHASED, debit: split.fromPurchased * coinValuePaise },
        { account: Account.COIN_LIABILITY_EARNED, debit: split.fromEarned * coinValuePaise },
        { account: Account.PRIZE_POOL_LIABILITY, credit: prize },
        { account: Account.PLATFORM_REVENUE, credit: payablePaise - prize },
      ],
      { memo: `capture ${order.receiptNo}`, orderId: order.id, tournamentId },
      tx,
    );
    await this.notifications.event('PAYMENT_SUCCESS', input.userId, { amount: `${coins} coins`, item: input.descriptionEn, receipt: order.receiptNo }, { link: `/orders/${order.id}`, tx });
    return order;
  }

  async checkout(order: Order): Promise<CheckoutDto> {
    const full = await this.prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: orderInclude });
    const isRzp = full.provider === 'RAZORPAY';
    let rzpKey: string | null = null;
    if (isRzp) {
      const gw = await this.config.get('payments.gateway');
      rzpKey = gw.razorpayKeyId?.trim() || (await this.razorpayProvider()).keyId || null;
    }
    return {
      order: toOrderDto(full),
      provider: (full.provider === 'NONE' ? 'MOCK' : full.provider) as CheckoutDto['provider'],
      providerOrderId: full.providerOrderId,
      checkoutUrl: full.status === 'CREATED' ? full.checkoutUrl : null,
      keyId: rzpKey,
      currency: 'INR',
      amountPaise: full.amountPaise,
      completed: full.status === 'PAID',
    };
  }

  async myOrders(userId: string) {
    const rows = await this.prisma.order.findMany({ where: { userId }, include: orderInclude, orderBy: { createdAt: 'desc' }, take: 100 });
    return rows.map(toOrderDto);
  }

  async myOrder(userId: string, id: string) {
    let o = await this.prisma.order.findUnique({ where: { id }, include: orderInclude });
    if (!o || o.userId !== userId) throw new NotFoundException('Order not found');
    // The app polls this while the payment page is open. If the webhook has not landed yet (or never will), ask the gateway directly.
    if (o.status === 'CREATED' && o.providerOrderId) {
      const p = o.provider === 'RAZORPAY' ? await this.razorpayProvider() : this.providers[o.provider as ProviderName];
      if (p?.fetchStatus) {
        try {
          const st = await p.fetchStatus(o.providerOrderId);
          if (st.paid) {
            if (Number.isSafeInteger(st.amountPaise)) {
              await this.applyOutcome(p.name, { eventId: `poll:${o.providerOrderId}`, type: 'PAYMENT_CAPTURED', providerOrderId: o.providerOrderId, providerPaymentId: st.paymentId, amountPaise: st.amountPaise });
              o = await this.prisma.order.findUniqueOrThrow({ where: { id }, include: orderInclude });
            } else {
              this.logger.warn(`Status check for order ${id} reported paid without a valid integer amountPaise`);
            }
          }
        } catch (e) {
          this.logger.warn(`Status check for order ${id} failed: ${(e as Error).message}`);
        }
      }
    }
    const dto = toOrderDto(o);
    const snapshot = readUpiSnapshot(o.manualUpiSnapshot);
    if (dto.manualUpi && snapshot && o.status === 'CREATED' && o.expiresAt > new Date()) {
      const amount = (o.amountPaise / 100).toFixed(2);
      const query = new URLSearchParams({ pa: snapshot.upiId, pn: snapshot.payeeName, am: amount, cu: 'INR', tr: o.receiptNo, tn: o.receiptNo });
      const upiUrl = `upi://pay?${query.toString().replace(/\+/g, '%20')}`;
      dto.manualUpi.instructions = {
        upiId: snapshot.upiId,
        payeeName: snapshot.payeeName,
        upiUrl,
        qrImage: await toDataURL(upiUrl, { width: 300, margin: 4, errorCorrectionLevel: 'M' }),
      };
    }
    return dto;
  }

  async submitManualUtr(userId: string, orderId: string, utr: string) {
    try {
      const updated = await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`;
        const order = await tx.order.findUnique({ where: { id: orderId }, include: orderInclude });
        if (!order || order.userId !== userId || order.provider !== 'MANUAL_UPI') {
          throw new NotFoundException('UPI order not found');
        }
        if (order.manualUtr === utr) return order;
        const expired = order.status === 'CANCELLED' && order.failureReason === 'Checkout expired';
        if (order.manualUtr || (order.status !== 'CREATED' && !expired)) {
          throw new ConflictException('This order already has a payment reference or is closed');
        }
        const updated = await tx.order.update({
          where: { id: orderId },
          data: { status: 'PENDING_REVIEW', manualUtr: utr, manualSubmittedAt: new Date(), failureReason: null },
          include: orderInclude,
        });
        await this.audit.log({ type: 'USER', id: userId }, { action: 'payment.upi_reference_submitted', entityType: 'Order', entityId: orderId }, tx);
        return updated;
      });
      return toOrderDto(updated);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('This UTR has already been submitted. Check your order history or contact support.');
      }
      throw error;
    }
  }

  async reviewManualUpi(orderId: string, decision: { approved: true; amountPaise: number } | { approved: false; reason: string }, actor: AuditActor) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`;
      const order = await tx.order.findUnique({ where: { id: orderId } });
      if (!order || order.provider !== 'MANUAL_UPI' || order.kind !== 'COIN_TOPUP') throw new NotFoundException('UPI order not found');
      if (order.status !== 'PENDING_REVIEW' || !order.manualUtr) throw new ConflictException('This order is no longer pending review');
      if (decision.approved && decision.amountPaise !== order.amountPaise) {
        throw new BadRequestException('The amount received must match the order total.');
      }
      const reviewTime = new Date();
      const updated = await tx.order.update({
        where: { id: orderId },
        data: {
          manualReviewedBy: actor.type === 'SYSTEM' ? 'SYSTEM' : actor.id,
          manualReviewedAt: reviewTime,
          ...(decision.approved
            ? { status: 'PAID', paidAt: reviewTime, providerPaymentId: order.manualUtr }
            : { status: 'FAILED', failureReason: decision.reason }),
        },
        include: orderInclude,
      });
      if (decision.approved) {
        await this.ledger.post([
          { account: Account.MANUAL_UPI_BANK, debit: order.amountPaise },
          { account: Account.COIN_LIABILITY_PURCHASED, credit: order.amountPaise },
        ], { orderId, memo: `UPI transfer ${order.receiptNo}` }, tx);
        await this.fulfill(orderId, tx);
      }
      await this.audit.log(actor, {
        action: decision.approved ? 'payment.upi_approved' : 'payment.upi_rejected',
        entityType: 'Order',
        entityId: orderId,
        meta: decision.approved ? { amountPaise: decision.amountPaise } : { reason: decision.reason },
      }, tx);
      return toOrderDto(updated);
    });
  }

  // ------------------------------------------------------------- Webhooks

  async handleWebhook(providerName: string, rawBody: Buffer, headers: Record<string, string | string[] | undefined>) {
    let provider = this.provider(providerName.toUpperCase());
    if (providerName.toUpperCase() === 'RAZORPAY') {
      provider = await this.razorpayProvider();
    }
    const signatureValid = provider.verifySignature(rawBody, headers);
    // Never persist unsigned requests: a forged event id would otherwise shadow the genuine event (unique provider+eventId) and drop real payments.
    if (!signatureValid) {
      this.logger.warn(`Rejected ${providerName} webhook with invalid signature`);
      throw new ForbiddenException('Invalid signature');
    }
    let body: unknown;
    try {
      body = JSON.parse(rawBody.toString('utf8'));
    } catch {
      throw new BadRequestException('Invalid JSON');
    }
    const eventHeader = typeof headers['x-razorpay-event-id'] === 'string' ? (headers['x-razorpay-event-id'] as string) : undefined;
    let outcome: WebhookOutcome;
    try {
      outcome = (provider as PaymentProvider & { parseWebhook(b: unknown, e?: string): WebhookOutcome }).parseWebhook(body, eventHeader);
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }

    if (typeof outcome.eventId !== 'string' || !outcome.eventId || outcome.eventId.length > 200) {
      throw new BadRequestException('Missing or invalid event id');
    }

    let event;
    try {
      event = await this.prisma.paymentEvent.create({
        data: { provider: provider.name, eventId: outcome.eventId, type: outcome.type, signatureValid, payload: body as Prisma.InputJsonValue },
      });
    } catch (e) {
      if (!(e instanceof Prisma.PrismaClientKnownRequestError) || e.code !== 'P2002') throw e;
      event = await this.prisma.paymentEvent.findUniqueOrThrow({ where: { provider_eventId: { provider: provider.name, eventId: outcome.eventId } } });
      if (event.processedAt) return { ok: true, duplicate: true };
      // A persisted event is not an acknowledgement until its idempotent outcome committed.
      // Replay the original authenticated payload, not a replacement using the same event id.
      outcome = provider.parseWebhook(event.payload, event.eventId);
    }
    try {
      const orderId = await this.applyOutcome(provider.name, outcome);
      await this.prisma.paymentEvent.update({ where: { id: event.id }, data: { processedAt: new Date(), orderId, error: null } });
      return { ok: true };
    } catch (e) {
      await this.prisma.paymentEvent.update({ where: { id: event.id }, data: { error: (e as Error).message.slice(0, 500) } });
      this.logger.error(`Webhook ${event.id} failed: ${(e as Error).message}`);
      throw new ServiceUnavailableException('Payment event could not be processed; retry delivery');
    }
  }

  private async applyOutcome(provider: string, o: WebhookOutcome): Promise<string | null> {
    if (o.type === 'IGNORED') return null;
    if (o.type === 'REFUND_PROCESSED') {
      const order = o.providerPaymentId ? await this.prisma.order.findFirst({ where: { providerPaymentId: o.providerPaymentId } }) : null;
      return order?.id ?? null;
    }
    let order = o.providerOrderId ? await this.prisma.order.findUnique({ where: { providerOrderId: o.providerOrderId } }) : null;
    if (!order && o.notesReceipt) {
      order = await this.prisma.order.findUnique({ where: { receiptNo: o.notesReceipt } });
    }
    if (!order || order.provider !== provider) throw new Error('Order not found for webhook');

    if (o.type === 'PAYMENT_FAILED') {
      const res = await this.prisma.order.updateMany({ where: { id: order.id, status: 'CREATED' }, data: { status: 'FAILED', failureReason: o.failureReason ?? 'Payment failed' } });
      if (res.count) await this.notifications.event('PAYMENT_FAILED', order.userId, { amount: formatRupees(order.amountPaise), item: order.descriptionEn }, { link: `/orders/${order.id}` });
      return order.id;
    }

    // PAYMENT_CAPTURED
    if (!Number.isSafeInteger(o.amountPaise) || o.amountPaise !== order.amountPaise) throw new Error(`Amount mismatch: got ${o.amountPaise}, expected ${order.amountPaise}`);
    if (order.status === 'PAID' || order.status === 'REFUNDED' || order.status === 'REFUND_PENDING') return order.id;
    const late = order.status === 'CANCELLED' || order.status === 'FAILED';
    let lateRefundId: string | null = null;
    await this.prisma.$transaction(async (tx) => {
      const res = await tx.order.updateMany({
        where: { id: order.id, status: { in: ['CREATED', 'CANCELLED', 'FAILED'] } },
        data: { status: 'PAID', paidAt: new Date(), providerPaymentId: o.providerPaymentId },
      });
      if (!res.count) return;
      await this.postCapture(order, tx);
      await this.notifications.event('PAYMENT_SUCCESS', order.userId, { amount: formatRupees(order.amountPaise), item: order.descriptionEn, receipt: order.receiptNo }, { link: `/orders/${order.id}`, tx });
      if (late) {
        const refund = await tx.refund.create({
          data: { orderId: order.id, amountPaise: order.amountPaise, reason: 'Payment received after checkout expired', requestedBy: 'SYSTEM' },
        });
        await tx.order.update({ where: { id: order.id }, data: { status: 'REFUND_PENDING' } });
        lateRefundId = refund.id;
        return;
      }
      await this.fulfill(order.id, tx);
    });
    // Money arrived after the order expired: durable Refund row is already persisted, now settle with the gateway.
    if (lateRefundId) {
      await this.processRefund(lateRefundId, { type: 'SYSTEM' }).catch((e) =>
        this.logger.error(`Late payment refund ${lateRefundId} deferred for retry: ${(e as Error).message}`),
      );
    }
    return order.id;
  }

  /** Instant client-side verification for standard Razorpay checkout */
  async verifyRazorpayPayment(
    userId: string,
    input: { orderId: string; razorpayOrderId: string; razorpayPaymentId: string; razorpaySignature: string },
  ) {
    const order = await this.prisma.order.findUnique({ where: { id: input.orderId }, include: orderInclude });
    if (!order || order.userId !== userId) throw new NotFoundException('Order not found');
    if (order.provider !== 'RAZORPAY' || !order.providerOrderId || order.providerOrderId !== input.razorpayOrderId) {
      throw new BadRequestException('Payment does not belong to this order');
    }
    if (order.status === 'PAID') return toOrderDto(order);

    const provider = await this.razorpayProvider();
    const isValid = provider.verifyPaymentSignature(input.razorpayOrderId, input.razorpayPaymentId, input.razorpaySignature);
    if (!isValid) {
      throw new BadRequestException('Invalid payment signature');
    }

    // A checkout signature authenticates the identifiers, not capture or the charged amount.
    const captured = await provider.fetchPayment(input.razorpayPaymentId);
    if (captured.status !== 'captured' || captured.order_id !== order.providerOrderId || captured.currency !== 'INR' || captured.amount !== order.amountPaise) {
      throw new BadRequestException('Payment has not been captured for this order and amount');
    }

    await this.applyOutcome('RAZORPAY', {
      eventId: `client-verify:${input.razorpayPaymentId}`,
      type: 'PAYMENT_CAPTURED',
      providerOrderId: order.providerOrderId ?? input.razorpayOrderId,
      providerPaymentId: input.razorpayPaymentId,
      amountPaise: order.amountPaise,
    });

    const updated = await this.prisma.order.findUniqueOrThrow({ where: { id: input.orderId }, include: orderInclude });
    return toOrderDto(updated);
  }

  /** Development only: simulate the gateway sending a signed webhook for this order. */
  async mockPay(orderId: string, userId: string, outcome: 'success' | 'failure') {
    if (process.env.NODE_ENV === 'production') {
      throw new ForbiddenException('Simulated checkout is disabled in production');
    }
    const order = await this.prisma.order.findUnique({ where: { id: orderId } });
    if (!order || order.userId !== userId) throw new NotFoundException('Order not found');
    if (order.provider !== 'MOCK') throw new BadRequestException('This order does not use the mock gateway');
    if (order.status !== 'CREATED') throw new ConflictException(`Order is ${order.status.toLowerCase()}`);
    const body = JSON.stringify({
      id: `evt_${randomBytes(8).toString('hex')}`,
      event: outcome === 'success' ? 'payment.captured' : 'payment.failed',
      orderId: order.providerOrderId,
      paymentId: `mock_pay_${randomBytes(6).toString('hex')}`,
      amountPaise: order.amountPaise,
      reason: outcome === 'failure' ? 'Payment declined (simulated)' : undefined,
    });
    await this.handleWebhook('MOCK', Buffer.from(body), { 'x-mock-signature': this.mock.sign(body) });
    return this.myOrder(userId, orderId);
  }

  // ------------------------------------------------------------- Fulfilment & ledger

  private async postCapture(order: Order, tx: Tx) {
    const { gatewayFeePercent } = await this.config.get('payments.policy');
    const fee = Math.round((order.amountPaise * gatewayFeePercent) / 100);
    let prize = 0;
    let tournamentId: string | null = null;
    if (order.kind === 'TOURNAMENT_ENTRY') {
      const reg = await tx.registration.findUnique({ where: { id: order.refId }, include: { tournament: true } });
      if (reg) {
        tournamentId = reg.tournamentId;
        if (reg.tournament.fundingSource === 'ENTRY_FEES') prize = order.amountPaise - Math.round((order.amountPaise * reg.tournament.platformFeePercent) / 100);
      }
    }
    await this.ledger.post(
      [
        { account: Account.GATEWAY_RECEIVABLE, debit: order.amountPaise },
        { account: Account.PRIZE_POOL_LIABILITY, credit: prize },
        // Top-ups are not revenue until the coins are spent on a reward.
        { account: order.kind === 'COIN_TOPUP' ? Account.COIN_LIABILITY_PURCHASED : Account.PLATFORM_REVENUE, credit: order.amountPaise - prize },
      ],
      { memo: `capture ${order.receiptNo}`, orderId: order.id, tournamentId },
      tx,
    );
    await this.ledger.post(
      [
        { account: Account.GATEWAY_FEES, debit: fee },
        { account: Account.GATEWAY_RECEIVABLE, credit: fee },
      ],
      { memo: `gateway fee ${order.receiptNo}`, orderId: order.id, tournamentId },
      tx,
    );
  }

  /** Deliver what was bought. Called inside the payment transaction. */
  async fulfill(orderId: string, tx: Tx) {
    const order = await tx.order.findUniqueOrThrow({ where: { id: orderId } });
    if (order.kind === 'COIN_TOPUP') {
      await this.wallet.fulfilTopUp(tx, order);
      return;
    }
    if (order.kind === 'TOURNAMENT_ENTRY') {
      const reg = await tx.registration.findUnique({ where: { id: order.refId }, include: { tournament: true } });
      if (!reg) return;
      const confirmed = await tx.registration.count({ where: { tournamentId: reg.tournamentId, status: 'CONFIRMED' } });
      if (confirmed >= reg.tournament.maxParticipants || !['REG_OPEN', 'REG_CLOSED', 'SCHEDULED'].includes(reg.tournament.status)) {
        await tx.registration.update({ where: { id: reg.id }, data: { status: 'CANCELLED', cancelReason: 'Seats filled before payment completed' } });
        // Persist the refund durably inside the transaction so a process crash cannot drop it.
        const refund = await tx.refund.create({
          data: { orderId: order.id, amountPaise: order.amountPaise, reason: 'Tournament full or closed when payment completed', requestedBy: 'SYSTEM' },
        });
        await tx.order.update({ where: { id: order.id }, data: { status: 'REFUND_PENDING' } });
        await this.audit.log({ type: 'SYSTEM' }, { action: 'refund.request', entityType: 'Refund', entityId: refund.id, meta: { orderId: order.id, amount: order.amountPaise, reason: 'over_capacity' } }, tx);
        setImmediate(() => void this.processRefund(refund.id, { type: 'SYSTEM' }).catch((e) => this.logger.error(`Auto-refund ${refund.id} deferred: ${(e as Error).message}`)));
        return;
      }
      await tx.registration.update({ where: { id: reg.id }, data: { status: 'CONFIRMED' } });
      const xp = await this.config.get('gamification.xp');
      await this.xp.award(reg.userId, xp.perTournamentJoined, 'tournament', reg.tournamentId, tx);
      await this.notifications.event('TOURNAMENT_REGISTERED', reg.userId, { tournament: { en: reg.tournament.titleEn, hi: reg.tournament.titleHi }, startsAt: whenVar(reg.tournament.startsAt) }, { link: `/tournament/${reg.tournament.slug}`, tx });
    } else {
      const series = await tx.testSeries.findUniqueOrThrow({ where: { id: order.refId } });
      const existing = await tx.enrollment.findUnique({ where: { userId_seriesId: { userId: order.userId, seriesId: series.id } } });
      const base = existing && existing.expiresAt > new Date() && !existing.revokedAt ? existing.expiresAt : new Date();
      const expiresAt = new Date(base.getTime() + series.validityDays * 86_400_000);
      await tx.enrollment.upsert({
        where: { userId_seriesId: { userId: order.userId, seriesId: series.id } },
        create: { userId: order.userId, seriesId: series.id, source: 'PURCHASE', orderId: order.id, expiresAt },
        update: { source: 'PURCHASE', orderId: order.id, expiresAt, revokedAt: null },
      });
      await this.notifications.event('SERIES_UNLOCKED', order.userId, { series: { en: series.titleEn, hi: series.titleHi } }, { link: `/series/${series.slug}`, tx });
    }
  }

  // ------------------------------------------------------------- Refunds

  /**
   * Request a refund. System refunds (cancellations, late payments) are approved automatically.
   * Admin refunds above the configured threshold need a second, different approver.
   */
  async requestRefund(orderId: string, amountPaise: number | undefined, reason: string, actor: AuditActor, autoApprove = false) {
    const { order, refund, amount } = await this.prisma.$transaction(async (tx) => {
      // Reserve refundable funds under the order lock so simultaneous requests cannot exceed the capture.
      await tx.$queryRaw`SELECT id FROM "Order" WHERE id = ${orderId} FOR UPDATE`;
      const order = await tx.order.findUnique({ where: { id: orderId }, include: { refunds: true } });
      if (!order) throw new NotFoundException('Order not found');
      if (order.provider === 'MANUAL_UPI') throw new BadRequestException('Contact finance to reconcile a refund for this bank transfer.');
      if (!['PAID', 'REFUND_PENDING'].includes(order.status)) throw new ConflictException(`Order is ${order.status.toLowerCase()}`);
      const refunded = order.refunds.filter((r) => ['REQUESTED', 'APPROVED', 'PROCESSED'].includes(r.status)).reduce((s, r) => s + r.amountPaise, 0);
      const amount = amountPaise ?? order.amountPaise - refunded;
      if (!Number.isSafeInteger(amount) || amount <= 0 || amount + refunded > order.amountPaise) throw new BadRequestException('Refund exceeds the amount paid');
      if (order.provider === 'COINS' && (amount !== order.amountPaise || refunded > 0)) throw new BadRequestException('Orders paid with coins can only be refunded in full');
      if (order.kind === 'COIN_TOPUP' && (amount !== order.amountPaise || refunded > 0)) {
        throw new BadRequestException('Coin top-ups can only be refunded in full');
      }
      const refund = await tx.refund.create({
        data: { orderId, amountPaise: amount, reason, requestedBy: actor.type === 'SYSTEM' ? 'SYSTEM' : actor.id ?? 'unknown' },
      });
      if (order.kind === 'COIN_TOPUP') {
        await this.wallet.holdTopUpForRefund(tx, order, refund.id);
      }
      await tx.order.update({ where: { id: orderId }, data: { status: 'REFUND_PENDING' } });
      await this.audit.log(actor, { action: 'refund.request', entityType: 'Refund', entityId: refund.id, meta: { orderId, amount, reason } }, tx);
      return { order, refund, amount };
    });
    if (autoApprove) return this.processRefund(refund.id, actor);
    await this.notifications.event('REFUND_INITIATED', order.userId, { amount: formatRupees(amount), receipt: order.receiptNo }, { link: `/orders/${order.id}` });
    return refund;
  }

  async approveRefund(refundId: string, actor: AuditActor) {
    const { refund, shouldProcess } = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Refund" WHERE id = ${refundId} FOR UPDATE`;
      const r = await tx.refund.findUnique({ where: { id: refundId } });
      if (!r) throw new NotFoundException('Refund not found');
      if (!['REQUESTED', 'APPROVED'].includes(r.status)) throw new ConflictException(`Refund is ${r.status.toLowerCase()}`);
      if (r.requestedBy === actor.id) throw new ForbiddenException('The requester cannot approve their own refund');
      const { refundDualApprovalAbovePaise } = await this.config.get('payments.policy');
      const needsTwo = r.amountPaise > refundDualApprovalAbovePaise;
      if (r.status === 'REQUESTED') {
        const updated = await tx.refund.update({ where: { id: r.id }, data: { status: 'APPROVED', approvedById: actor.id } });
        await this.audit.log(actor, { action: 'refund.approve', entityType: 'Refund', entityId: r.id, meta: { needsSecondApproval: needsTwo } }, tx);
        return { refund: updated, shouldProcess: !needsTwo };
      }
      if (!needsTwo) throw new ConflictException('Already approved');
      if (r.approvedById === actor.id) throw new ForbiddenException('A different admin must give the second approval');
      const updated = await tx.refund.update({ where: { id: r.id }, data: { secondApproverId: actor.id } });
      await this.audit.log(actor, { action: 'refund.second_approval', entityType: 'Refund', entityId: r.id }, tx);
      return { refund: updated, shouldProcess: true };
    });
    if (!shouldProcess) return refund;
    return this.processRefund(refund.id, actor);
  }

  async rejectRefund(refundId: string, reason: string, actor: AuditActor) {
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Refund" WHERE id = ${refundId} FOR UPDATE`;
      const r = await tx.refund.findUnique({ where: { id: refundId }, include: { order: { include: { refunds: true } } } });
      if (!r) throw new NotFoundException('Refund not found');
      if (!['REQUESTED', 'APPROVED'].includes(r.status)) throw new ConflictException(`Refund is ${r.status.toLowerCase()}`);
      await tx.refund.update({ where: { id: r.id }, data: { status: 'REJECTED' } });
      if (r.order.kind === 'COIN_TOPUP') {
        await this.wallet.releaseTopUpRefundHold(tx, r.order, r.id);
      }
      const stillPending = r.order.refunds.some((x) => x.id !== r.id && ['REQUESTED', 'APPROVED'].includes(x.status));
      if (!stillPending && r.order.status === 'REFUND_PENDING') {
        const processed = r.order.refunds.filter((x) => x.status === 'PROCESSED').reduce((s, x) => s + x.amountPaise, 0);
        await tx.order.update({ where: { id: r.orderId }, data: { status: processed >= r.order.amountPaise ? 'REFUNDED' : 'PAID' } });
      }
      await this.audit.log(actor, { action: 'refund.reject', entityType: 'Refund', entityId: r.id, meta: { reason } }, tx);
    });
    return { ok: true };
  }

  private async processRefund(refundId: string, actor: AuditActor) {
    const r = await this.prisma.refund.findUniqueOrThrow({ where: { id: refundId }, include: { order: { include: { refunds: true } } } });
    const order = r.order;
    if (r.status === 'PROCESSED') return r;
    if (order.kind === 'COIN_TOPUP') {
      await this.wallet.assertTopUpRefundable(order, this.prisma, r.id);
    }
    let providerRefundId: string;
    try {
      if (order.provider === 'NONE') providerRefundId = 'no-payment';
      else if (order.provider === 'COINS') providerRefundId = 'coins';
      else if (order.provider === 'RAZORPAY') {
        const provider = await this.razorpayProvider();
        providerRefundId = (await provider.refund({ providerPaymentId: order.providerPaymentId!, amountPaise: r.amountPaise, receiptNo: order.receiptNo })).providerRefundId;
      } else {
        providerRefundId = (await this.provider(order.provider).refund({ providerPaymentId: order.providerPaymentId!, amountPaise: r.amountPaise, receiptNo: order.receiptNo })).providerRefundId;
      }
    } catch (e) {
      await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Refund" WHERE id = ${r.id} FOR UPDATE`;
        await tx.refund.update({ where: { id: r.id }, data: { status: 'FAILED' } });
        if (order.kind === 'COIN_TOPUP') await this.wallet.releaseTopUpRefundHold(tx, order, r.id);
        const stillPending = order.refunds.some((x) => x.id !== r.id && ['REQUESTED', 'APPROVED'].includes(x.status));
        if (!stillPending && order.status === 'REFUND_PENDING') {
          const processedSoFar = order.refunds.filter((x) => x.status === 'PROCESSED').reduce((s, x) => s + x.amountPaise, 0);
          await tx.order.update({ where: { id: order.id }, data: { status: processedSoFar >= order.amountPaise ? 'REFUNDED' : 'PAID' } });
        }
        await this.audit.log(actor, { action: 'refund.failed', entityType: 'Refund', entityId: r.id, meta: { error: (e as Error).message } }, tx);
      });
      throw new ServiceUnavailableException(`Refund failed: ${(e as Error).message}`);
    }
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Refund" WHERE id = ${r.id} FOR UPDATE`;
      const fresh = await tx.refund.findUniqueOrThrow({ where: { id: r.id } });
      if (fresh.status === 'PROCESSED') return fresh;
      await tx.refund.update({ where: { id: r.id }, data: { status: 'PROCESSED', providerRefundId, processedAt: new Date(), approvedById: r.approvedById ?? (actor.type === 'SYSTEM' ? 'SYSTEM' : actor.id) } });
      const processed = order.refunds.filter((x) => x.status === 'PROCESSED' && x.id !== r.id).reduce((s, x) => s + x.amountPaise, 0) + r.amountPaise;
      const full = processed >= order.amountPaise;
      const pending = order.refunds.some((x) => x.id !== r.id && ['REQUESTED', 'APPROVED'].includes(x.status));
      await tx.order.update({ where: { id: order.id }, data: { status: full ? 'REFUNDED' : pending ? 'REFUND_PENDING' : 'PAID' } });

      // Reverse the capture split proportionally.
      const capture = await tx.ledgerEntry.findMany({ where: { orderId: order.id, memo: { startsWith: 'capture' } } });
      const prizeCredit = capture.filter((c) => c.account === Account.PRIZE_POOL_LIABILITY).reduce((s, c) => s + c.creditPaise, 0);
      const prizePart = order.amountPaise ? Math.round((r.amountPaise * prizeCredit) / order.amountPaise) : 0;
      if (order.kind === 'COIN_TOPUP') await this.wallet.reverseTopUp(tx, order, r.id);
      // Coin orders go back to the wallet, not the gateway.
      let credits: { account: AccountName; credit: number }[] = [{ account: Account.GATEWAY_RECEIVABLE, credit: r.amountPaise }];
      if (order.provider === 'COINS') {
        const { coinValuePaise } = await this.wallet.settings();
        const split = await this.wallet.refundSpend(tx, order.userId, order.id, `Refund: ${order.descriptionEn}`.slice(0, 120));
        credits = [
          { account: Account.COIN_LIABILITY_PURCHASED, credit: (split?.fromPurchased ?? 0) * coinValuePaise },
          { account: Account.COIN_LIABILITY_EARNED, credit: (split?.fromEarned ?? 0) * coinValuePaise },
        ];
      }
      await this.ledger.post(
        [
          { account: Account.PRIZE_POOL_LIABILITY, debit: prizePart },
          { account: order.kind === 'COIN_TOPUP' ? Account.COIN_LIABILITY_PURCHASED : Account.PLATFORM_REVENUE, debit: r.amountPaise - prizePart },
          ...credits,
        ],
        { memo: `refund ${order.receiptNo}`, orderId: order.id, tournamentId: capture[0]?.tournamentId ?? null },
        tx,
      );

      if (full) {
        if (order.kind === 'TOURNAMENT_ENTRY') {
          await tx.registration.updateMany({ where: { id: order.refId, orderId: order.id, status: { not: 'CANCELLED' } }, data: { status: 'CANCELLED', cancelReason: r.reason } });
        } else if (order.kind === 'SERIES_PURCHASE') {
          await tx.enrollment.updateMany({ where: { orderId: order.id }, data: { revokedAt: new Date() } });
        }
      }
      await this.notifications.event('REFUND_PROCESSED', order.userId, { amount: formatRupees(r.amountPaise), receipt: order.receiptNo, reason: r.reason }, { link: `/orders/${order.id}`, tx });
      await this.audit.log(actor, { action: 'refund.processed', entityType: 'Refund', entityId: r.id, meta: { providerRefundId, amount: r.amountPaise } }, tx);
      return tx.refund.findUniqueOrThrow({ where: { id: r.id } });
    });
  }

  // ------------------------------------------------------------- Housekeeping

  private async expireSingleOrder(o: { id: string; kind: OrderKind; refId: string; userId: string; descriptionEn: string }) {
    await this.prisma.$transaction(async (tx) => {
      const res = await tx.order.updateMany({ where: { id: o.id, status: 'CREATED' }, data: { status: 'CANCELLED', failureReason: 'Checkout expired' } });
      if (res.count) await this.notifications.event('CHECKOUT_EXPIRED', o.userId, { item: o.descriptionEn }, { link: `/orders/${o.id}`, tx });
      if (res.count && o.kind === 'TOURNAMENT_ENTRY') {
        await tx.registration.updateMany({ where: { id: o.refId, status: 'PENDING_PAYMENT' }, data: { status: 'CANCELLED', cancelReason: 'Checkout expired' } });
      }
    });
  }

  private async expireOrdersScheduled(): Promise<ScheduleHint> {
    const openOrders = await this.prisma.order.findMany({
      where: { status: 'CREATED' },
      orderBy: { expiresAt: 'asc' },
      take: 200,
      select: { id: true, kind: true, refId: true, userId: true, descriptionEn: true, expiresAt: true },
    });
    if (!openOrders.length) return { active: false };
    const nowMs = Date.now();
    const due = openOrders.filter((o) => o.expiresAt.getTime() < nowMs);
    for (const o of due) await this.expireSingleOrder(o);
    if (due.length > 0) return { active: true };
    return {
      active: false,
      nextDelayMs: Math.max(60_000, Math.min(1_800_000, openOrders[0].expiresAt.getTime() - nowMs + 1_000)),
    };
  }

  async expireOrders() {
    const due = await this.prisma.order.findMany({ where: { status: 'CREATED', expiresAt: { lt: new Date() } }, select: { id: true, kind: true, refId: true, userId: true, descriptionEn: true } });
    for (const o of due) await this.expireSingleOrder(o);
    return due.length;
  }

  /** Gateway-captured totals vs ledger, for the reconciliation view. */
  async reconciliation() {
    const [paid, refunds, events, balances, manual] = await Promise.all([
      this.prisma.order.aggregate({ where: { provider: { not: 'COINS' }, status: { in: ['PAID', 'REFUND_PENDING', 'REFUNDED'] } }, _sum: { amountPaise: true }, _count: true }),
      this.prisma.refund.aggregate({ where: { status: 'PROCESSED', order: { provider: { not: 'COINS' } } }, _sum: { amountPaise: true }, _count: true }),
      this.prisma.paymentEvent.groupBy({ by: ['provider', 'type'], _count: true, where: { error: null } }),
      this.ledger.balances(),
      this.prisma.order.aggregate({ where: { provider: 'MANUAL_UPI', status: 'PAID' }, _sum: { amountPaise: true } }),
    ]);
    const receivable = balances.find((b) => b.account === Account.GATEWAY_RECEIVABLE);
    const fees = balances.find((b) => b.account === Account.GATEWAY_FEES);
    const manualCollected = manual._sum.amountPaise ?? 0;
    const manualLedger = balances.find((b) => b.account === Account.MANUAL_UPI_BANK);
    const expected = (paid._sum.amountPaise ?? 0) - manualCollected - (refunds._sum.amountPaise ?? 0) - ((fees?.debitPaise ?? 0) - (fees?.creditPaise ?? 0));
    const ledgerReceivable = (receivable?.debitPaise ?? 0) - (receivable?.creditPaise ?? 0);
    const failedEvents = await this.prisma.paymentEvent.count({ where: { error: { not: null } } });
    return {
      ordersPaid: paid._count,
      capturedPaise: paid._sum.amountPaise ?? 0,
      refundsProcessed: refunds._count,
      refundedPaise: refunds._sum.amountPaise ?? 0,
      expectedReceivablePaise: expected,
      ledgerReceivablePaise: ledgerReceivable,
      manualCollectedPaise: manualCollected,
      manualMatched: manualCollected === (manualLedger?.debitPaise ?? 0) - (manualLedger?.creditPaise ?? 0),
      matched: expected === ledgerReceivable,
      failedWebhookEvents: failedEvents,
      events,
      balances,
    };
  }
}
