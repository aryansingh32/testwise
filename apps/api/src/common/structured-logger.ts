import type { LoggerService } from '@nestjs/common';

/**
 * Single-line structured JSON logger for production platforms (Render, Docker, Loki)
 * so stack traces and request correlation IDs stay intact on one log record.
 */
export class StructuredLogger implements LoggerService {
  private emit(level: 'log' | 'error' | 'warn' | 'debug' | 'verbose', message: unknown, context?: string, trace?: string) {
    const entry: Record<string, unknown> = {
      ts: new Date().toISOString(),
      level,
      ...(context ? { context } : {}),
      msg: message instanceof Error ? message.message : typeof message === 'string' ? message : JSON.stringify(message),
      ...(trace ? { trace } : message instanceof Error && message.stack ? { trace: message.stack } : {}),
    };
    const line = JSON.stringify(entry);
    if (level === 'error') process.stderr.write(`${line}\n`);
    else process.stdout.write(`${line}\n`);
  }

  log(message: unknown, context?: string) {
    this.emit('log', message, context);
  }

  error(message: unknown, trace?: string, context?: string) {
    this.emit('error', message, context, trace);
  }

  warn(message: unknown, context?: string) {
    this.emit('warn', message, context);
  }

  debug(message: unknown, context?: string) {
    if (process.env.LOG_LEVEL === 'debug') this.emit('debug', message, context);
  }

  verbose(message: unknown, context?: string) {
    if (process.env.LOG_LEVEL === 'verbose' || process.env.LOG_LEVEL === 'debug') this.emit('verbose', message, context);
  }
}
