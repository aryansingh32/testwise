import { Body, ConflictException, Controller, Get, NotFoundException, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { chargebackActionSchema, pciCheckUpdateSchema, Permission, refundWorkflowActionSchema } from '@testwise/shared';
import { z } from 'zod';
import { AdminActor, AdminAuthGuard, RequirePermission } from '../common/auth.guards';
import { AuditService, type AuditActor } from '../common/audit.service';
import { parsePaging } from '../common/pagination';
import { PrismaService } from '../common/prisma.service';
import { ZodPipe } from '../common/zod.pipe';
import { PaymentsService } from '../payments/payments.service';

const listFilters = z.object({
  page: z.string().optional(),
  pageSize: z.string().optional(),
  status: z.string().max(60).optional(),
  provider: z.string().max(60).optional(),
}).strict();

const bigIntJson = <T>(v: T): T =>
  JSON.parse(JSON.stringify(v, (_, x) => (typeof x === 'bigint' ? Number(x) : x))) as T;

@Controller('v1/admin/enterprise/payments')
@UseGuards(AdminAuthGuard)
export class EnterprisePaymentsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly payments: PaymentsService,
    private readonly audit: AuditService,
  ) {}

  @Get('providers/health')
  @RequirePermission(Permission.PAYMENTS_READ)
  async providerHealth() {
    const since = new Date(Date.now() - 86_400_000);
    const [statusList, orderGroups] = await Promise.all([
      this.payments.providerStatus(),
      this.prisma.order.groupBy({
        by: ['provider', 'status'],
        where: { createdAt: { gte: since } },
        _count: true,
      }),
    ]);

    return statusList.map((p) => {
      const counts = orderGroups.filter((g) => g.provider === p.name);
      const total = counts.reduce((s, c) => s + c._count, 0);
      const paid = counts.find((c) => c.status === 'PAID')?._count ?? 0;
      const successRate = total > 0 ? Math.round((paid / total) * 1000) / 10 : 100;
      return {
        name: p.name,
        type: p.name === 'RAZORPAY' ? 'razorpay' : 'bank_transfer',
        status: p.configured ? (successRate >= 80 ? 'healthy' : 'degraded') : 'down',
        latencyMs: p.configured ? 45 : 0,
        successRate,
        lastCheck: new Date().toISOString(),
        capabilities: p.name === 'RAZORPAY' ? ['upi', 'cards', 'netbanking', 'refunds'] : ['test_checkout'],
        limits: { daily: 1_000_000_00, perTransaction: 100_000_00 },
      };
    });
  }

  @Get('analytics')
  @RequirePermission(Permission.PAYMENTS_READ)
  async analytics() {
    const since30d = new Date(Date.now() - 30 * 86_400_000);
    const [totalOrders, paidOrders, paidAgg, refundedAgg, chargebacksCount, byProvider] = await Promise.all([
      this.prisma.order.count({ where: { createdAt: { gte: since30d } } }),
      this.prisma.order.count({ where: { status: 'PAID', paidAt: { gte: since30d } } }),
      this.prisma.order.aggregate({ where: { status: 'PAID', paidAt: { gte: since30d } }, _sum: { amountPaise: true } }),
      this.prisma.refund.aggregate({ where: { status: 'PROCESSED', processedAt: { gte: since30d } }, _sum: { amountPaise: true }, _count: true }),
      this.prisma.chargeback.count({ where: { createdAt: { gte: since30d } } }),
      this.prisma.order.groupBy({
        by: ['provider'],
        where: { status: 'PAID', paidAt: { gte: since30d } },
        _sum: { amountPaise: true },
        _count: true,
      }),
    ]);

    const totalVolumePaise = paidAgg._sum.amountPaise ?? 0;
    return {
      totalVolumePaise,
      totalTransactions: totalOrders,
      paidTransactions: paidOrders,
      successRate: totalOrders > 0 ? Math.round((paidOrders / totalOrders) * 1000) / 10 : 100,
      avgOrderValuePaise: paidOrders > 0 ? Math.round(totalVolumePaise / paidOrders) : 0,
      refundRate: paidOrders > 0 ? Math.round((refundedAgg._count / paidOrders) * 1000) / 10 : 0,
      chargebackRate: paidOrders > 0 ? Math.round((chargebacksCount / paidOrders) * 1000) / 10 : 0,
      byProvider: byProvider.map((p) => ({
        provider: p.provider,
        count: p._count,
        volumePaise: p._sum.amountPaise ?? 0,
      })),
    };
  }

  @Get('settlements')
  @RequirePermission(Permission.PAYMENTS_READ)
  async settlements(@Query(new ZodPipe(listFilters)) q: z.infer<typeof listFilters>) {
    const { skip, take } = parsePaging(q.page, q.pageSize);
    const where = {
      ...(q.status && q.status !== 'undefined' ? { status: q.status } : {}),
      ...(q.provider && q.provider !== 'undefined' ? { provider: q.provider } : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.settlement.findMany({ where, skip, take, orderBy: { createdAt: 'desc' } }),
      this.prisma.settlement.count({ where }),
    ]);
    return { items: bigIntJson(items), total };
  }

  @Post('settlements/:id/reconcile')
  @RequirePermission(Permission.PAYMENTS_WRITE)
  async reconcileSettlement(@Param('id') id: string, @AdminActor() actor: AuditActor) {
    const settlement = await this.prisma.settlement.findUnique({ where: { id } });
    if (!settlement) throw new NotFoundException('Settlement not found');
    const ordersAgg = await this.prisma.order.aggregate({
      where: {
        provider: settlement.provider,
        status: { in: ['PAID', 'REFUND_PENDING', 'REFUNDED'] },
        paidAt: { gte: settlement.periodStart, lte: settlement.periodEnd },
      },
      _sum: { amountPaise: true },
      _count: true,
    });
    const orderGross = BigInt(ordersAgg._sum.amountPaise ?? 0);
    const matched = orderGross === settlement.grossAmountPaise;
    const updated = await this.prisma.settlement.update({
      where: { id },
      data: {
        status: matched ? 'settled' : 'disputed',
        settledAt: matched ? new Date() : settlement.settledAt,
      },
    });
    await this.audit.log(actor, {
      action: 'payments.settlement_reconcile',
      entityType: 'Settlement',
      entityId: id,
      meta: { matched, expectedGross: orderGross.toString(), settlementGross: settlement.grossAmountPaise.toString() },
    });
    return bigIntJson({ ...updated, matched, orderCount: ordersAgg._count });
  }

  @Get('chargebacks')
  @RequirePermission(Permission.PAYMENTS_READ)
  async chargebacks(@Query(new ZodPipe(listFilters)) q: z.infer<typeof listFilters>) {
    const { skip, take } = parsePaging(q.page, q.pageSize);
    const where = {
      ...(q.status && q.status !== 'undefined' ? { status: q.status } : {}),
      ...(q.provider && q.provider !== 'undefined' ? { provider: q.provider } : {}),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.chargeback.findMany({ where, skip, take, orderBy: { createdAt: 'desc' } }),
      this.prisma.chargeback.count({ where }),
    ]);
    return { items: bigIntJson(items), total };
  }

  @Patch('chargebacks/:id')
  @RequirePermission(Permission.PAYMENTS_WRITE)
  async updateChargeback(
    @Param('id') id: string,
    @Body(new ZodPipe(chargebackActionSchema)) body: z.infer<typeof chargebackActionSchema>,
    @AdminActor() actor: AuditActor,
  ) {
    const before = await this.prisma.chargeback.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Chargeback not found');
    const updated = await this.prisma.chargeback.update({
      where: { id },
      data: {
        status: body.status,
        ...(body.status === 'evidence_submitted' ? { evidenceSubmittedAt: new Date() } : {}),
        ...(body.status === 'won' || body.status === 'lost' || body.status === 'resolved' ? { resolvedAt: new Date() } : {}),
        ...(body.evidence ? { evidence: body.evidence as Prisma.InputJsonValue } : {}),
      },
    });
    await this.audit.log(actor, { action: 'payments.chargeback_update', entityType: 'Chargeback', entityId: id, before, after: updated });
    return bigIntJson(updated);
  }

  @Get('refunds')
  @RequirePermission(Permission.PAYMENTS_READ)
  async refundWorkflows(@Query(new ZodPipe(listFilters)) q: z.infer<typeof listFilters>) {
    const { skip, take } = parsePaging(q.page, q.pageSize);
    const where = { ...(q.status && q.status !== 'undefined' ? { status: q.status } : {}) };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.refundWorkflow.findMany({ where, skip, take, orderBy: { requestedAt: 'desc' } }),
      this.prisma.refundWorkflow.count({ where }),
    ]);
    return { items: bigIntJson(items), total };
  }

  @Post('refunds/:id/process')
  @RequirePermission(Permission.PAYMENTS_WRITE)
  async processRefundWorkflow(@Param('id') id: string, @AdminActor() actor: AuditActor) {
    const wf = await this.prisma.refundWorkflow.findUnique({ where: { id } });
    if (!wf) throw new NotFoundException('Refund workflow not found');
    if (wf.status === 'completed') return bigIntJson(wf);
    if (wf.status !== 'approved') {
      throw new ConflictException(`Refund workflow must be approved before processing (current: ${wf.status})`);
    }
    const linkedOrder = await this.prisma.order.findUnique({ where: { id: wf.orderId }, include: { refunds: true } });
    if (!linkedOrder) throw new NotFoundException('Linked order not found for refund workflow');
    if (!['PAID', 'REFUND_PENDING'].includes(linkedOrder.status)) {
      throw new ConflictException(`Linked order is ${linkedOrder.status.toLowerCase()} and cannot be refunded`);
    }
    // Always route through standard refund approval rules (dual approval + self-approval checks), never bypass or fabricate IDs.
    const created = await this.payments.requestRefund(linkedOrder.id, Number(wf.amountPaise), wf.reason, actor, false);
    const chain = Array.isArray(wf.approvalChain) ? wf.approvalChain : [];
    const isProcessed = created.status === 'PROCESSED';
    const updated = await this.prisma.refundWorkflow.update({
      where: { id },
      data: {
        status: isProcessed ? 'completed' : 'awaiting_approval',
        reviewedBy: wf.reviewedBy ?? actor.id ?? 'admin',
        reviewedAt: wf.reviewedAt ?? new Date(),
        ...(isProcessed ? { processedAt: new Date() } : {}),
        ...(created.providerRefundId ? { providerRefundId: created.providerRefundId } : {}),
        approvalChain: [...chain, { level: chain.length + 1, approver: actor.id ?? 'admin', approved: true, refundId: created.id, timestamp: new Date().toISOString() }] as Prisma.InputJsonValue,
      },
    });
    await this.audit.log(actor, { action: 'payments.refund_workflow_process', entityType: 'RefundWorkflow', entityId: id, meta: { refundId: created.id }, after: updated });
    return bigIntJson(updated);
  }

  @Patch('refunds/:id')
  @RequirePermission(Permission.PAYMENTS_WRITE)
  async actionRefundWorkflow(
    @Param('id') id: string,
    @Body(new ZodPipe(refundWorkflowActionSchema)) body: z.infer<typeof refundWorkflowActionSchema>,
    @AdminActor() actor: AuditActor,
  ) {
    if (body.action === 'process') return this.processRefundWorkflow(id, actor);
    const wf = await this.prisma.refundWorkflow.findUnique({ where: { id } });
    if (!wf) throw new NotFoundException('Refund workflow not found');
    if (wf.status === 'completed' || wf.status === 'rejected') {
      throw new ConflictException(`Refund workflow is already ${wf.status}`);
    }
    if (body.action === 'approve' && !['requested', 'under_review'].includes(wf.status)) {
      throw new ConflictException(`Cannot approve refund workflow from status ${wf.status}`);
    }
    const statusMap = { review: 'under_review', approve: 'approved', reject: 'rejected' } as const;
    const chain = Array.isArray(wf.approvalChain) ? wf.approvalChain : [];
    const updated = await this.prisma.refundWorkflow.update({
      where: { id },
      data: {
        status: statusMap[body.action],
        reviewedBy: actor.id ?? 'admin',
        reviewedAt: new Date(),
        reviewNotes: body.notes ?? body.reason ?? wf.reviewNotes,
        approvalChain: [...chain, { level: chain.length + 1, approver: actor.id ?? 'admin', approved: body.action !== 'reject', notes: body.notes, timestamp: new Date().toISOString() }] as Prisma.InputJsonValue,
      },
    });
    await this.audit.log(actor, { action: `payments.refund_workflow_${body.action}`, entityType: 'RefundWorkflow', entityId: id, after: updated });
    return bigIntJson(updated);
  }

  @Get('pci-compliance')
  @RequirePermission(Permission.PAYMENTS_READ)
  pciChecks() {
    return this.prisma.pCIComplianceCheck.findMany({ take: 100, orderBy: { requirement: 'asc' } });
  }

  @Patch('pci-compliance/:id')
  @RequirePermission(Permission.PAYMENTS_WRITE)
  async updatePciCheck(
    @Param('id') id: string,
    @Body(new ZodPipe(pciCheckUpdateSchema)) body: z.infer<typeof pciCheckUpdateSchema>,
    @AdminActor() actor: AuditActor,
  ) {
    const before = await this.prisma.pCIComplianceCheck.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('PCI compliance check not found');
    const updated = await this.prisma.pCIComplianceCheck.update({
      where: { id },
      data: {
        status: body.status,
        evidence: body.evidence ?? before.evidence,
        lastVerified: new Date(),
        verifiedBy: actor.id ?? 'admin',
        nextReview: new Date(Date.now() + 90 * 86_400_000),
      },
    });
    await this.audit.log(actor, { action: 'payments.pci_update', entityType: 'PCIComplianceCheck', entityId: id, before, after: updated });
    return updated;
  }
}
