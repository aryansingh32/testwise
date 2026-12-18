import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { Tournament, User } from '@prisma/client';
import type { CheckoutDto, Eligibility, MyTournamentRowDto, MyTournamentStateDto } from '@testwise/shared';
import { AppConfigService } from '../app-config/app-config.service';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../common/prisma.service';
import { isMinor } from '../auth/user-mapper';
import { audienceReason } from '../common/eligibility';
import { XpService } from '../engagement/engagement.services';
import { NotificationsService } from '../notifications/notifications.service';
import { whenVar } from '../notifications/vars';
import { PaymentsService } from '../payments/payments.service';

type Reason = { en: string; hi: string };

@Injectable()
export class RegistrationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfigService,
    private readonly payments: PaymentsService,
    private readonly xp: XpService,
    private readonly notifications: NotificationsService,
    private readonly audit: AuditService,
  ) {}

  /** Check tournament eligibility rules against the student's profile and the age policy. */
  async eligibility(t: Tournament, user: User): Promise<Reason | null> {
    const el = (t.eligibility ?? {}) as Eligibility;
    const age = await this.config.get('policy.age');
    const exams = el.examIds?.length ? (await this.prisma.userExam.findMany({ where: { userId: user.id }, select: { examId: true } })).map((e) => e.examId) : [];
    const audienceIssue = audienceReason(el, user, exams);
    if (audienceIssue) return audienceIssue;
    if (el.requiresVerifiedEmail && (!user.email || (!user.firebaseUid && user.authProvider === 'PASSWORD'))) {
      return { en: 'Requires a verified email address on your account.', hi: 'आपके खाते पर सत्यापित ईमेल पता आवश्यक है।' };
    }
    const minor = isMinor(user, age.adultAge);
    if (t.entryMode === 'PAID' && minor && !age.minorPaidEntryAllowed) {
      return { en: `Paid tournaments are for students aged ${age.adultAge}+.`, hi: `सशुल्क टूर्नामेंट ${age.adultAge}+ आयु के छात्रों के लिए हैं।` };
    }
    if (minor && (t.proctorMode === 'AI' || t.proctorMode === 'LIVE')) {
      const proctoring = await this.config.get('proctoring.policy');
      if (proctoring.enabled && !proctoring.allowMinors) {
        return { en: 'This tournament uses camera and microphone proctoring, which is open to adults only.', hi: 'इस टूर्नामेंट में कैमरा और माइक से निगरानी होती है, जो केवल वयस्कों के लिए है।' };
      }
    }
    if (minor && age.minorRequiresGuardianConsent && !user.guardianConsent) {
      return { en: 'Parent or guardian consent is required.', hi: 'माता-पिता या अभिभावक की सहमति आवश्यक है।' };
    }
    return null;
  }

  private async load(slug: string) {
    const t = await this.prisma.tournament.findUnique({ where: { slug } });
    if (!t || t.status === 'DRAFT') throw new NotFoundException('Tournament not found');
    return t;
  }

  async state(userId: string, slug: string): Promise<MyTournamentStateDto> {
    const t = await this.load(slug);
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const [reg, attempt, finalVersion, provisional] = await Promise.all([
      this.prisma.registration.findUnique({ where: { tournamentId_userId: { tournamentId: t.id, userId } }, include: { order: true } }),
      this.prisma.attempt.findFirst({ where: { tournamentId: t.id, userId } }),
      this.prisma.resultVersion.findFirst({ where: { tournamentId: t.id, status: { in: ['FINAL', 'PROVISIONAL'] } } }),
      this.config.get('results.policy'),
    ]);
    const reason = await this.eligibility(t, user);
    const active = reg && reg.status !== 'CANCELLED';
    const pendingPayable = reg?.status === 'PENDING_PAYMENT' && reg.order?.status === 'CREATED' && reg.order.expiresAt > new Date();
    const { allowStudentCancelPaidEntry } = await this.config.get('payments.policy');
    return {
      registration: reg
        ? {
            id: reg.id,
            status: reg.status,
            orderId: reg.orderId,
            createdAt: reg.createdAt.toISOString(),
            roomId: (reg as { roomId?: string | null }).roomId ?? null,
            slotNumber: (reg as { slotNumber?: number | null }).slotNumber ?? null,
            side: ((reg as { side?: string | null }).side as 'A' | 'B' | null) ?? null,
            teamName: (reg as { teamName?: string | null }).teamName ?? null,
          }
        : null,
      eligible: !reason,
      ineligibleReasonEn: reason?.en ?? null,
      ineligibleReasonHi: reason?.hi ?? null,
      canRegister: t.status === 'REG_OPEN' && !reason && (!active || !!pendingPayable),
      canCancel:
        t.status === 'REG_OPEN' && !!active && (reg!.status !== 'CONFIRMED' || t.entryMode === 'FREE' || allowStudentCancelPaidEntry),
      canStart: t.status === 'LIVE' && reg?.status === 'CONFIRMED' && (!attempt || attempt.status === 'IN_PROGRESS') && t.endsAt > new Date(),
      attempt: attempt ? { id: attempt.id, status: attempt.status, score: attempt.status === 'IN_PROGRESS' ? null : attempt.score } : null,
      resultAvailable: !!finalVersion || (t.status === 'LIVE' && provisional.showLiveLeaderboard) || !!attempt,
    };
  }

  async register(
    userId: string,
    slug: string,
    input: { couponCode?: string | null; idempotencyKey: string; roomId?: string | null; slotNumber?: number | null; side?: 'A' | 'B' | null; teamName?: string | null },
  ): Promise<{ status: string; checkout: CheckoutDto | null }> {
    const t = await this.load(slug);
    if (t.status !== 'REG_OPEN') throw new ConflictException('Registration is not open');
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const reason = await this.eligibility(t, user);
    if (reason) throw new ForbiddenException(reason.en);
    if (t.entryMode === 'PAID') {
      const money = await this.config.get('policy.money');
      if (!money.paidEntryEnabled) throw new ForbiddenException('Paid entry is currently disabled');
    }

    const existing = await this.prisma.registration.findUnique({ where: { tournamentId_userId: { tournamentId: t.id, userId } }, include: { order: true } });
    if (existing && ['CONFIRMED', 'WAITLISTED'].includes(existing.status)) return { status: existing.status, checkout: null };
    if (existing?.status === 'PENDING_PAYMENT' && existing.order?.status === 'CREATED' && existing.order.expiresAt > new Date()) {
      return { status: existing.status, checkout: await this.payments.checkout(existing.order) };
    }

    const { waitlistEnabled } = await this.config.get('payments.policy');
    const xpCfg = await this.config.get('gamification.xp');

    const result = await this.payments.singleFlight(JSON.stringify([userId, 'TOURNAMENT_ENTRY', t.id, input.idempotencyKey]), () => this.prisma.$transaction(async (tx) => {
      // Lock the tournament row so concurrent registrations cannot oversell seats.
      const tournamentId = t.id;
      await tx.$queryRaw`SELECT id FROM "Tournament" WHERE id = ${tournamentId} FOR UPDATE`;
      const current = await tx.tournament.findUniqueOrThrow({ where: { id: tournamentId } });
      if (current.status !== 'REG_OPEN' || current.registrationOpensAt > new Date() || current.registrationClosesAt <= new Date()) {
        throw new ConflictException('Registration is not open');
      }
      const currentReason = await this.eligibility(current, user);
      if (currentReason) throw new ForbiddenException(currentReason.en);
      if (current.entryMode === 'PAID' && !(await this.config.get('policy.money')).paidEntryEnabled) {
        throw new ForbiddenException('Paid entry is currently disabled');
      }
      const registered = await tx.registration.findUnique({ where: { tournamentId_userId: { tournamentId, userId } }, include: { order: true } });
      if (registered && ['CONFIRMED', 'WAITLISTED'].includes(registered.status)) return { status: registered.status, order: null };
      if (registered?.status === 'PENDING_PAYMENT' && registered.order?.status === 'CREATED' && registered.order.expiresAt > new Date()) {
        return { status: registered.status, order: registered.order };
      }
      // All capacity and pricing below use the terms read while holding the row lock.
      Object.assign(t, current);
      const taken = await tx.registration.count({
        where: {
          tournamentId: t.id,
          OR: [{ status: 'CONFIRMED' }, { status: 'PENDING_PAYMENT', order: { status: 'CREATED', expiresAt: { gt: new Date() } } }],
        },
      });
      const full = taken >= t.maxParticipants;
      const hasSlots = tx.tournamentSlot && (await tx.tournamentSlot.count({ where: { tournamentId: t.id } })) > 0;
      if (!hasSlots && (input.roomId || input.slotNumber || input.side)) {
        throw new ConflictException('This tournament has no room slots');
      }

      const claimSlotForReg = async (regId: string) => {
        if (!hasSlots) return;
        if (registered) await this.releaseSlot(regId, tx);
        const slot = await tx.tournamentSlot.findFirst({
          where: {
            tournamentId: t.id,
            status: 'AVAILABLE',
            room: { status: 'OPEN' },
            ...(input.roomId ? { roomId: input.roomId } : {}),
            ...(input.slotNumber ? { slotNumber: input.slotNumber } : {}),
            ...(input.side ? { side: input.side } : {}),
          },
          orderBy: { slotNumber: 'asc' },
        });
        if (!slot) throw new ConflictException('Requested room or slot is not available');
        const upd = await tx.tournamentSlot.updateMany({
          where: { id: slot.id, status: 'AVAILABLE' },
          data: { status: 'BOOKED', userId, registrationId: regId, teamName: input.teamName?.trim() || null, bookedAt: new Date() },
        });
        if (!upd.count) throw new ConflictException('That slot was just claimed by another player');
        await tx.registration.update({
          where: { id: regId },
          data: { roomId: slot.roomId, slotNumber: slot.slotNumber, side: slot.side, teamName: input.teamName?.trim() || null },
        });
        if (slot.roomId) {
          const openLeft = await tx.tournamentSlot.count({ where: { roomId: slot.roomId, status: 'AVAILABLE' } });
          if (openLeft === 0) {
            await tx.tournamentRoom.updateMany({ where: { id: slot.roomId, status: 'OPEN' }, data: { status: 'READY' } });
          }
        }
      };

      if (t.entryMode === 'FREE') {
        if (full && (!waitlistEnabled || hasSlots)) throw new ConflictException('This tournament is full');
        const status = full ? 'WAITLISTED' : 'CONFIRMED';
        const reg = await tx.registration.upsert({
          where: { tournamentId_userId: { tournamentId: t.id, userId } },
          create: { tournamentId: t.id, userId, status },
          update: { status, cancelReason: null, orderId: null, roomId: null, slotNumber: null, side: null, teamName: null },
        });
        if (status === 'CONFIRMED') {
          await claimSlotForReg(reg.id);
          await this.xp.award(userId, xpCfg.perTournamentJoined, 'tournament', t.id, tx);
        }
        await this.notifications.event(status === 'CONFIRMED' ? 'TOURNAMENT_REGISTERED' : 'TOURNAMENT_WAITLISTED', userId, { tournament: { en: t.titleEn, hi: t.titleHi }, startsAt: whenVar(t.startsAt) }, { link: `/tournament/${t.slug}`, tx });
        return { status, order: null };
      }

      if (full) throw new ConflictException('This tournament is full');
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${input.idempotencyKey}, 0))`;
      const priorOrder = await tx.order.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
      if (priorOrder) {
        if (priorOrder.userId !== userId || priorOrder.kind !== 'TOURNAMENT_ENTRY') {
          throw new ConflictException('This checkout key was already used for another purchase.');
        }
        throw new ConflictException('This checkout expired or was already used. Start a new checkout.');
      }
      const reg = await tx.registration.upsert({
        where: { tournamentId_userId: { tournamentId: t.id, userId } },
        create: { tournamentId: t.id, userId, status: 'PENDING_PAYMENT' },
        update: { status: 'PENDING_PAYMENT', cancelReason: null, orderId: null, roomId: null, slotNumber: null, side: null, teamName: null },
      });
      await claimSlotForReg(reg.id);
      // Coin-only: entry is paid from the wallet; short balance throws "Not enough coins" and rolls the whole registration back.
      const order = await this.payments.createCoinOrder(
        { userId, kind: 'TOURNAMENT_ENTRY', refId: reg.id, descriptionEn: `Entry: ${t.titleEn}`, amountPaise: t.entryFeePaise, couponCode: input.couponCode, idempotencyKey: input.idempotencyKey },
        tx,
      );
      await tx.registration.update({ where: { id: reg.id }, data: { orderId: order.id } });
      if (order.status === 'PAID') await this.payments.fulfill(order.id, tx);
      return { status: order.status === 'PAID' ? 'CONFIRMED' : 'PENDING_PAYMENT', order };
    }));

    await this.audit.log({ type: 'USER', id: userId }, { action: 'registration.create', entityType: 'Tournament', entityId: t.id, meta: { status: result.status } });
    return { status: result.status, checkout: result.order ? await this.payments.checkout(result.order) : null };
  }

  async cancel(userId: string, slug: string) {
    const t = await this.load(slug);
    if (t.status !== 'REG_OPEN') throw new ConflictException('Registrations can only be cancelled while registration is open');
    const reg = await this.prisma.registration.findUnique({ where: { tournamentId_userId: { tournamentId: t.id, userId } }, include: { order: true } });
    if (!reg || reg.status === 'CANCELLED') throw new NotFoundException('You are not registered');

    if (reg.status === 'CONFIRMED' && reg.order?.status === 'PAID') {
      const { allowStudentCancelPaidEntry } = await this.config.get('payments.policy');
      if (!allowStudentCancelPaidEntry) throw new ForbiddenException('Paid registrations cannot be cancelled by students; contact support');
      await this.payments.requestRefund(reg.order.id, undefined, 'Cancelled by student before registration closed', { type: 'SYSTEM' }, true);
      await this.releaseSlot(reg.id, undefined, reg.order.id);
    } else {
      await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Tournament" WHERE id = ${t.id} FOR UPDATE`;
        const current = await tx.tournament.findUniqueOrThrow({ where: { id: t.id } });
        if (current.status !== 'REG_OPEN' || current.registrationClosesAt <= new Date()) {
          throw new ConflictException('Registrations can only be cancelled while registration is open');
        }
        const cancelled = await tx.registration.updateMany({
          where: { id: reg.id, status: reg.status, orderId: reg.orderId },
          data: { status: 'CANCELLED', cancelReason: 'Cancelled by student' },
        });
        if (!cancelled.count) throw new ConflictException('Registration has changed. Refresh and try again');
        if (reg.order?.status === 'CREATED') {
          await tx.order.update({ where: { id: reg.order.id }, data: { status: 'CANCELLED', failureReason: 'Registration cancelled' } });
        }
        await this.releaseSlot(reg.id, tx);
      });
    }
    await this.audit.log({ type: 'USER', id: userId }, { action: 'registration.cancel', entityType: 'Tournament', entityId: t.id });
    await this.notifications.event('TOURNAMENT_REGISTRATION_CANCELLED', userId, { tournament: { en: t.titleEn, hi: t.titleHi } }, { link: `/tournament/${t.slug}` });
    if (reg.status === 'CONFIRMED' && t.entryMode === 'FREE') await this.promoteWaitlist(t.id);
    return this.state(userId, slug);
  }

  /** Move the earliest waitlisted students into free seats (free tournaments only). */
  async promoteWaitlist(tournamentId: string) {
    const xpCfg = await this.config.get('gamification.xp');
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Tournament" WHERE id = ${tournamentId} FOR UPDATE`;
      const t = await tx.tournament.findUniqueOrThrow({ where: { id: tournamentId } });
      if (t.entryMode !== 'FREE' || !['REG_OPEN', 'REG_CLOSED'].includes(t.status)) return 0;
      if (tx.tournamentSlot && await tx.tournamentSlot.count({ where: { tournamentId } })) return 0;
      const confirmed = await tx.registration.count({ where: { tournamentId, status: 'CONFIRMED' } });
      const free = t.maxParticipants - confirmed;
      if (free <= 0) return 0;
      const next = await tx.registration.findMany({ where: { tournamentId, status: 'WAITLISTED' }, orderBy: { createdAt: 'asc' }, take: free });
      for (const r of next) {
        await tx.registration.update({ where: { id: r.id }, data: { status: 'CONFIRMED' } });
        await this.xp.award(r.userId, xpCfg.perTournamentJoined, 'tournament', tournamentId, tx);
        await this.notifications.event('TOURNAMENT_WAITLIST_PROMOTED', r.userId, { tournament: { en: t.titleEn, hi: t.titleHi } }, { link: `/tournament/${t.slug}`, tx });
      }
      return next.length;
    });
  }

  private async releaseSlot(registrationId: string, tx?: Parameters<Parameters<PrismaService['$transaction']>[0]>[0], orderId?: string) {
    const db = tx ?? this.prisma;
    if (typeof db.tournamentSlot?.findUnique !== 'function') return;
    const slot = await db.tournamentSlot.findUnique({ where: { registrationId } });
    if (!slot) return;
    const released = await db.tournamentSlot.updateMany({
      where: {
        id: slot.id, registrationId, status: 'BOOKED',
        ...(orderId && { registration: { status: 'CANCELLED', orderId } }),
      },
      data: { status: 'AVAILABLE', userId: null, registrationId: null, teamName: null, bookedAt: null },
    });
    if (released.count && slot.roomId && db.tournamentRoom) {
      await db.tournamentRoom.updateMany({ where: { id: slot.roomId, status: 'READY' }, data: { status: 'OPEN' } });
    }
  }

  /** On room cancellation: refund every paid registration in that room and mark them cancelled. */
  async cancelRoomRegistrations(roomId: string, reason: string) {
    if (typeof this.prisma.registration?.findMany !== 'function') return 0;
    const regs = await this.prisma.registration.findMany({
      where: { roomId, status: { not: 'CANCELLED' } },
      include: { order: true, tournament: { select: { titleEn: true, titleHi: true, slug: true } } },
    });
    for (const r of regs) {
      if (r.order?.status === 'PAID' || r.order?.status === 'REFUND_PENDING') {
        try {
          await this.payments.requestRefund(r.order.id, undefined, reason, { type: 'SYSTEM' }, true);
        } catch (error) {
          const order = await this.prisma.order.findUnique({ where: { id: r.order.id }, select: { status: true } });
          if (order?.status !== 'REFUNDED') throw error;
        }
      } else if (r.order?.status === 'CREATED') {
        await this.prisma.order.updateMany({ where: { id: r.order.id, status: 'CREATED' }, data: { status: 'CANCELLED', failureReason: reason } });
      }
      await this.prisma.registration.updateMany({
        where: { id: r.id, roomId, orderId: r.orderId },
        data: { status: 'CANCELLED', cancelReason: reason },
      });
      if (typeof this.notifications.writeForUsers === 'function') {
        await this.notifications
          .writeForUsers(
            [r.userId],
            {
              titleEn: 'Tournament Room Cancelled',
              titleHi: 'टूर्नामेंट रूम रद्द हुआ',
              bodyEn: `${r.tournament.titleEn}: ${reason}`,
              bodyHi: `${r.tournament.titleHi ?? r.tournament.titleEn}: ${reason}`,
            },
            { category: 'TOURNAMENTS', eventKey: 'TOURNAMENT_CANCELLED', push: true, inbox: true, link: `/tournament/${r.tournament.slug}` },
          )
          .catch(() => undefined);
      }
    }
    return regs.length;
  }

  /** On cancellation: refund every paid registration and release everyone. */
  async cancelAll(tournamentId: string, reason: string) {
    const regs = await this.prisma.registration.findMany({ where: { tournamentId, status: { not: 'CANCELLED' } }, include: { order: true } });
    for (const r of regs) {
      if (r.order?.status === 'PAID' || r.order?.status === 'REFUND_PENDING') {
        try {
          await this.payments.requestRefund(r.order.id, undefined, `Tournament cancelled: ${reason}`, { type: 'SYSTEM' }, true);
        } catch {
          /* already refunding or failed; visible in Finance */
        }
      } else if (r.order?.status === 'CREATED') {
        await this.prisma.order.update({ where: { id: r.order.id }, data: { status: 'CANCELLED', failureReason: 'Tournament cancelled' } });
      }
      await this.prisma.registration.update({ where: { id: r.id }, data: { status: 'CANCELLED', cancelReason: `Tournament cancelled: ${reason}` } });
    }
    if (typeof this.prisma.tournamentSlot?.updateMany === 'function') {
      await this.prisma.tournamentSlot.updateMany({ where: { tournamentId, status: { not: 'CANCELLED' } }, data: { status: 'CANCELLED' } }).catch(() => undefined);
    }
    if (typeof this.prisma.tournamentRoom?.updateMany === 'function') {
      await this.prisma.tournamentRoom.updateMany({ where: { tournamentId, status: { not: 'CANCELLED' } }, data: { status: 'CANCELLED', cancelReason: reason } }).catch(() => undefined);
    }
    return regs.length;
  }

  async mine(userId: string): Promise<MyTournamentRowDto[]> {
    const regs = await this.prisma.registration.findMany({
      where: { userId, status: { not: 'CANCELLED' } },
      include: { tournament: true },
      orderBy: { tournament: { startsAt: 'desc' } },
    });
    const ids = regs.map((r) => r.tournamentId);
    const [attempts, entries] = await Promise.all([
      this.prisma.attempt.findMany({ where: { userId, tournamentId: { in: ids } } }),
      this.prisma.resultEntry.findMany({ where: { userId, version: { tournamentId: { in: ids }, status: { in: ['PROVISIONAL', 'FINAL'] } } }, include: { version: true } }),
    ]);
    return regs.map((r) => {
      const a = attempts.find((x) => x.tournamentId === r.tournamentId);
      const e = entries.find((x) => x.version.tournamentId === r.tournamentId);
      return {
        id: r.tournament.id, slug: r.tournament.slug, titleEn: r.tournament.titleEn, titleHi: r.tournament.titleHi,
        status: r.tournament.status, startsAt: r.tournament.startsAt.toISOString(), endsAt: r.tournament.endsAt.toISOString(),
        bannerColor: r.tournament.bannerColor, registrationStatus: r.status, attemptStatus: a?.status ?? null,
        rank: e?.rank ?? null, score: e ? e.score + e.adjustment : a?.score ?? null,
      };
    });
  }
}
