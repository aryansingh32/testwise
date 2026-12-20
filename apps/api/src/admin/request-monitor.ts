import { Logger } from '@nestjs/common';
import { randomUUID } from 'crypto';
import type { NextFunction, Response } from 'express';
import type { AuthedRequest } from '../common/auth.guards';
import type { RequestWithId } from '../common/request-id';
import { runtimeMetrics } from '../common/runtime-metrics';
import type { MonitoringService } from './services';
import { extractVisitorId, normalizeIp, type TelemetryService } from '../telemetry/telemetry.service';

function normalizeMetricPath(rawPath: string): string {
  return rawPath
    .split('/')
    .map((seg) => {
      if (!seg) return seg;
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(seg)) return ':id';
      if (/^c[a-z0-9]{20,}$/i.test(seg)) return ':id';
      if (/^\d{4,}$/.test(seg)) return ':id';
      return seg;
    })
    .join('/')
    .slice(0, 200) || '/';
}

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
  return (req: AuthedRequest & RequestWithId, res: Response, next: NextFunction) => {
    const reqPath = ((req.originalUrl ?? req.url ?? req.path ?? '/').split('?')[0]) || '/';
    if ((req.method === 'GET' || req.method === 'HEAD') && (reqPath === '/ping' || reqPath === '/ping/')) {
      return next();
    }
    runtimeMetrics.onHttpStart();
    const start = performance.now();
    res.once('finish', () => {
      runtimeMetrics.onHttpFinish(res.statusCode);
      if (reqPath === '/health' || req.method === 'OPTIONS') return;
      if (pending >= 100) { warn(); return; }
      pending++;
      const durationMs = performance.now() - start;
      const path = typeof req.route?.path === 'string' && req.route.path !== '*'
        ? req.route.path
        : normalizeMetricPath(reqPath);
      const ip = normalizeIp(req as never);
      const userId = req.user?.id ?? null;
      const correlationId = typeof req.id === 'string' && req.id ? req.id : randomUUID();
      const logEntry = {
        requestId: correlationId, method: req.method, path,
        responseStatus: res.statusCode, responseTimeMs: durationMs,
        userId, adminId: req.admin?.id ?? null,
        ip, userAgent: null,
        queryParams: null, bodyParams: null, responseBody: null,
      };
      const p1 = typeof monitoring.queueRequestLog === 'function'
        ? monitoring.queueRequestLog(logEntry)
        : monitoring.logRequest(logEntry);
      // Do not pollute student VisitorSession analytics with admin console or static upload requests.
      const isStudentTraffic = !path.startsWith('/v1/admin') && !path.startsWith('/uploads');
      const p2 = telemetry && isStudentTraffic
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
