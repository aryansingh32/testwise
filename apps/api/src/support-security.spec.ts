import { SupportController, deletionRequestSchema } from './student.controller';
import { ZodPipe } from './common/zod.pipe';

describe('support request boundaries', () => {
  it('rejects associating another user order with a support ticket', async () => {
    const prisma = { order: { findFirst: jest.fn().mockResolvedValue(null) }, supportTicket: { create: jest.fn() } };
    const controller = new SupportController(prisma as any, { get: jest.fn().mockResolvedValue({ ticketsEnabled: true }) } as any, {} as any, {} as any);
    await expect(controller.create({ id: 'user-1' } as any, { orderId: 'foreign-order', category: 'PAYMENT', subject: 'Help', message: 'Please help' } as any)).rejects.toThrow('Order not found');
    expect(prisma.order.findFirst).toHaveBeenCalledWith({ where: { id: 'foreign-order', userId: 'user-1' }, select: { id: true } });
    expect(prisma.supportTicket.create).not.toHaveBeenCalled();
  });
  it.each([42, {}, [], null])('rejects a non-string deletion reason %j', reason => {
    expect(() => new ZodPipe(deletionRequestSchema).transform({ reason })).toThrow('Validation failed');
  });
  it('accepts an omitted reason', () => {
    expect(new ZodPipe(deletionRequestSchema).transform({})).toEqual({});
  });
});
