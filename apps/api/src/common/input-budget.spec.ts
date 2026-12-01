import { z } from 'zod';
import { assertInputBudget } from './input-budget';
import { ZodPipe } from './zod.pipe';

describe('bounded request validation', () => {
  it('rejects oversized collections before invoking Zod', () => {
    const schema = { safeParse: jest.fn() };
    const pipe = new ZodPipe(schema as never);
    expect(() => pipe.transform(new Array(2001).fill({}))).toThrow('validation limits');
    expect(schema.safeParse).not.toHaveBeenCalled();
  });
  it('rejects deeply nested and cyclic values without recursion', () => {
    const cyclic: { self?: unknown } = {}; cyclic.self = cyclic;
    expect(() => assertInputBudget(cyclic)).toThrow('validation limits');
    let nested: unknown = 'value';
    for (let i = 0; i < 40; i++) nested = { nested };
    expect(() => assertInputBudget(nested)).toThrow('validation limits');
  });
  it('retains normal schema validation and parsed defaults', () => {
    expect(new ZodPipe(z.object({ ids: z.array(z.string()), enabled: z.boolean().default(false) })).transform({ ids: ['a'] })).toEqual({ ids: ['a'], enabled: false });
  });
  it('allows explicitly bounded large admin audiences', () => {
    expect(() => assertInputBudget({ audience: { userRefs: new Array(50_000).fill('student') } }, { maxArrayLength: 50_000, maxNodes: 100_000 })).not.toThrow();
  });
});
