import 'reflect-metadata';

try {
  process.loadEnvFile('.env');
} catch {
  // No .env file: rely on real environment variables (Railway).
}
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { MonitoringService } from './admin/services';
import { requestMonitor } from './admin/request-monitor';
import { TelemetryService } from './telemetry/telemetry.service';
import { AppModule } from './app.module';
import { AdaptiveScheduler } from './common/adaptive-scheduler';
import { RedisIoAdapter } from './common/redis-io.adapter';
import { lifecycle } from './common/lifecycle';
import { validateProductionEnvironment } from './common/production-env';
import { requestId } from './common/request-id';
import { runtimeMetrics } from './common/runtime-metrics';
import { StorageService, UPLOAD_DIR } from './common/storage.service';
import { StructuredLogger } from './common/structured-logger';
import type { NextFunction, Request, Response } from 'express';

// Node 20 terminates the process on an unhandled rejection. A stray failure in one background job must not take the
// whole API (and every exam in progress) down, so log it. A truly unexpected exception leaves the process in an unknown
// state: log and exit so the orchestrator restarts a clean instance.
process.on('unhandledRejection', (reason) => {
  Logger.error(`Unhandled promise rejection: ${reason instanceof Error ? reason.stack ?? reason.message : String(reason)}`, undefined, 'Process');
});
process.on('uncaughtException', (err) => {
  Logger.error(`Uncaught exception, exiting: ${err.stack ?? err.message}`, undefined, 'Process');
  setTimeout(() => process.exit(1), 100).unref();
});

async function bootstrap() {
  validateProductionEnvironment(process.env);
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    rawBody: true,
    ...(process.env.NODE_ENV === 'production' ? { logger: new StructuredLogger() } : {}),
  });
  app.set('trust proxy', 1);
  // `simple` = Node's flat querystring: `?q[]=a&q[b]=c` stays plain strings instead of becoming arrays/objects that reach the database layer.
  app.set('query parser', 'simple');
  app.use(requestId);
  app.use(requestMonitor(app.get(MonitoringService), app.get(TelemetryService)));
  // While draining, ask clients to drop their keep-alive connection after this response so the server can close promptly.
  app.use((_req: unknown, res: { setHeader(k: string, v: string): void }, next: () => void) => {
    if (lifecycle.draining) res.setHeader('Connection', 'close');
    next();
  });
  app.use(helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    hsts: process.env.NODE_ENV === 'production',
  }));
  const origins = (process.env.CORS_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const devLanOrigin = /^https?:\/\/(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+)(:\d+)?$/;
  const corsOrigin =
    process.env.NODE_ENV === 'production'
      ? (origins.length ? origins : true)
      : (origin: string | undefined, cb: (err: Error | null, allow?: boolean) => void) => {
          if (!origin || !origins.length || origins.includes(origin) || devLanOrigin.test(origin)) cb(null, true);
          else cb(null, false);
        };
  app.enableCors({ origin: corsOrigin, credentials: true, exposedHeaders: ['x-request-id', 'retry-after', 'x-visitor-id'] });
  app.useWebSocketAdapter(new RedisIoAdapter(app));
  app.useStaticAssets(UPLOAD_DIR, { prefix: '/uploads/', maxAge: '7d', index: false });
  const publicStorage = app.get(StorageService);
  if (publicStorage.isExternalEnabled()) {
    app.use('/uploads', (req: Request, res: Response, next: NextFunction) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return next();
      let relKey = '';
      try {
        relKey = decodeURIComponent(req.path).replace(/^\/+/, '');
      } catch {
        return next();
      }
      if (!relKey) return next();
      void publicStorage.readPublic(relKey).then((obj) => {
        if (!obj) return next();
        res.setHeader('Content-Type', obj.mime);
        res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        if (req.method === 'HEAD') res.status(200).end();
        else res.status(200).send(obj.data);
      }).catch(() => next());
    });
  }
  const port = Number(process.env.PORT ?? 4000);
  const host = process.env.HOST?.trim() || '0.0.0.0';
  await app.listen(port, host);
  // Must exceed the load balancer's idle timeout (nginx/ALB/Railway ~60s); Node's 5s default closes sockets the proxy still
  // considers open, which surfaces as sporadic 502s under bursty traffic.
  const server = app.getHttpServer() as import('http').Server;
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;

  /**
   * Graceful shutdown. Nest's own hooks destroy modules (disconnecting the database) BEFORE the HTTP server closes, which
   * fails every request still running during a rolling deploy. Instead: report `draining` on /health so the load balancer
   * stops routing here, optionally wait for it to notice (SHUTDOWN_DELAY_MS), stop accepting connections, let in-flight
   * requests finish (bounded), and only then tear the app down.
   */
  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    lifecycle.draining = true;
    AdaptiveScheduler.stopAll();
    Logger.log(`${signal} received: draining`, 'Bootstrap');
    const delay = Number(process.env.SHUTDOWN_DELAY_MS ?? 0);
    if (delay > 0) await new Promise((r) => setTimeout(r, delay));
    const drained = new Promise<void>((resolve) => server.close(() => resolve()));
    // Connections that finish a request during the drain become idle afterwards; keep sweeping them until the server is closed.
    const sweep = setInterval(() => server.closeIdleConnections?.(), 200);
    sweep.unref?.();
    const limit = Number(process.env.SHUTDOWN_TIMEOUT_MS ?? 15_000);
    await Promise.race([
      drained,
      new Promise<void>((r) => {
        const t = setTimeout(r, limit);
        t.unref?.();
      }),
    ]);
    clearInterval(sweep);
    await AdaptiveScheduler.drainAll(5_000);
    Logger.log(`Shutdown metrics snapshot: ${JSON.stringify(runtimeMetrics.snapshot())}`, 'Bootstrap');
    try {
      await app.close();
    } catch (e) {
      Logger.error(`Error while closing: ${(e as Error).message}`, undefined, 'Bootstrap');
    }
    process.exit(0);
  };
  process.once('SIGTERM', () => void shutdown('SIGTERM'));
  process.once('SIGINT', () => void shutdown('SIGINT'));
  Logger.log(`API listening on ${host}:${port}`, 'Bootstrap');
}
void bootstrap();
