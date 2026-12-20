/** Validate release-critical configuration before creating network/database connections. Never include secret values in errors. */
export function validateProductionEnvironment(env: NodeJS.ProcessEnv) {
  if (env.NODE_ENV !== 'production') return;
  for (const name of ['JWT_USER_SECRET', 'JWT_ADMIN_SECRET']) {
    if (!env[name] || env[name]!.length < 32) throw new Error(`${name} must contain at least 32 characters in production`);
  }
  if (env.JWT_USER_SECRET === env.JWT_ADMIN_SECRET) throw new Error('User and admin JWT secrets must be different');
  if (!env.DEVICE_HASH_SALT || env.DEVICE_HASH_SALT.length < 16) {
    throw new Error('DEVICE_HASH_SALT must contain at least 16 characters in production');
  }
  const origins = (env.CORS_ORIGINS ?? '').split(',').map((value) => value.trim()).filter(Boolean);
  if (!origins.length) throw new Error('CORS_ORIGINS must explicitly list the production web and admin origins');
  for (const origin of origins) {
    let url: URL;
    try { url = new URL(origin); } catch { throw new Error('CORS_ORIGINS contains an invalid origin'); }
    if (!['http:', 'https:'].includes(url.protocol) || url.origin !== origin || url.username || url.password) throw new Error('CORS_ORIGINS must contain origins without paths, credentials or wildcards');
    if (url.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw new Error('Production browser origins must use HTTPS');
  }
}
