import { Logger } from '@nestjs/common';
import { randomUUID } from 'crypto';
import type { NextFunction, Response } from 'express';
import type { AuthedRequest } from '../common/auth.guards';
import { runtimeMetrics } from '../common/runtime-metrics';
import type { MonitoringService } from './services';
import { extractVisitorId, normalizeIp, type TelemetryService } from '../telemetry/telemetry.service';

/** Bounded operational metadata; excludes bodies, query strings and credentials. */
export function requestMonitor(monitoring: MonitoringService, telemetry?: TelemetryService) {
  let pending = 0;
  let lastWarning = 0;
  const warn = () => {
    if (Date.now() - lastWarning > 60000) {
      lastWarning = Date.now();
      Logger.warn('Request telemetry unavailable or saturated; some requests were not recorded', 'RequestMonitor');
    }
  };
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    const reqPath = ((req.originalUrl ?? req.url ?? req.path ?? '/').split('?')[0]) || '/';
    if ((req.method === 'GET' || req.method === 'HEAD') && (reqPath === '/ping' || reqPath === '/ping/')) {
      return next();
    }
    runtimeMetrics.onHttpStart();
    const start = performance.now();
    res.once('finish', () => {
      runtimeMetrics.onHttpFinish(res.statusCode);
      if (reqPath === '/health') return;
      if (pending >= 100) { warn(); return; }
      pending++;
      const durationMs = performance.now() - start;
      const path = typeof req.route?.path === 'string' ? req.route.path : '[unmatched]';
      const ip = normalizeIp(req as never);
      const userId = req.user?.id ?? null;
      const logEntry = {
        requestId: randomUUID(), method: req.method, path,
        responseStatus: res.statusCode, responseTimeMs: durationMs,
        userId, adminId: req.admin?.id ?? null,
        ip, userAgent: null,
        queryParams: null, bodyParams: null, responseBody: null,
      };
      const p1 = typeof monitoring.queueRequestLog === 'function'
        ? monitoring.queueRequestLog(logEntry)
        : monitoring.logRequest(logEntry);
      const p2 = telemetry
        ? telemetry.recordHttpActivity({
            userId,
            visitorId: extractVisitorId(req as never),
            ip,
            route: path,
            method: req.method,
            statusCode: res.statusCode,
            durationMs,
            userAgent: typeof req.headers?.['user-agent'] === 'string' ? req.headers['user-agent'] : null,
            deviceFingerprint: typeof req.headers?.['x-device-id'] === 'string' ? req.headers['x-device-id'] : null,
          })
        : Promise.resolve();
      void Promise.all([p1, p2]).catch(warn).finally(() => { pending--; });
    });
    next();
  };
}
