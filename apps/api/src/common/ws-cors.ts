/**
 * Origin allowlist callback for Socket.IO gateways.
 * Mirrors HTTP CORS policy: in production, browser origins must appear in CORS_ORIGINS;
 * requests without an Origin header (native mobile apps, server-to-server probes) remain allowed.
 */
export function wsCorsOrigin(
  origin: string | undefined,
  callback: (err: Error | null, allow?: boolean) => void,
) {
  if (!origin || process.env.NODE_ENV !== 'production') {
    callback(null, true);
    return;
  }
  const allowed = (process.env.CORS_ORIGINS ?? '')
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
  if (allowed.includes(origin)) {
    callback(null, true);
    return;
  }
  callback(new Error('Origin not allowed by CORS'));
}
