import { BadRequestException, PipeTransform } from '@nestjs/common';
import { assertInputBudget, type InputBudget } from './input-budget';
import type { ZodTypeAny, infer as ZodInfer } from 'zod';

/** Validates and parses a request value with a shared zod schema. */
export class ZodPipe<S extends ZodTypeAny> implements PipeTransform<unknown, ZodInfer<S>> {
  constructor(private readonly schema: S, private readonly budget: InputBudget = {}) {}

  transform(value: unknown): ZodInfer<S> {
    assertInputBudget(value, this.budget);
    const result = this.schema.safeParse(value);
    if (!result.success) {
      throw new BadRequestException({
        message: 'Validation failed',
        issues: result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
    }
    return result.data;
  }
}
