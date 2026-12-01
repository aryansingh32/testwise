import { BadRequestException } from '@nestjs/common';

export interface InputBudget { maxNodes?: number; maxArrayLength?: number; maxDepth?: number }
/** Bound validation work before Zod allocates one issue for every malformed child. */
export function assertInputBudget(value: unknown, options: InputBudget = {}) {
  const { maxNodes = 20_000, maxArrayLength = 2_000, maxDepth = 32 } = options;
  const pending: { value: unknown; depth: number }[] = [{ value, depth: 0 }];
  let nodes = 0;
  while (pending.length) {
    const item = pending.pop()!;
    if (++nodes > maxNodes || item.depth > maxDepth) throw new BadRequestException('Request structure exceeds validation limits');
    if (!item.value || typeof item.value !== 'object') continue;
    const children = Array.isArray(item.value) ? item.value : Object.values(item.value);
    if (children.length > maxArrayLength || nodes + pending.length + children.length > maxNodes) throw new BadRequestException('Request structure exceeds validation limits');
    for (const child of children) pending.push({ value: child, depth: item.depth + 1 });
  }
}
