import { validateProductionEnvironment } from './production-env';
const valid = () => ({ NODE_ENV: 'production', JWT_USER_SECRET: 'u'.repeat(32), JWT_ADMIN_SECRET: 'a'.repeat(32), DEVICE_HASH_SALT: 's'.repeat(24), CORS_ORIGINS: 'https://app.example.com,https://admin.example.com' });
describe('production startup configuration', () => {
  it('accepts explicit HTTPS origins and independent secrets', () => expect(() => validateProductionEnvironment(valid())).not.toThrow());
  it('leaves local development unchanged', () => expect(() => validateProductionEnvironment({ NODE_ENV: 'development' })).not.toThrow());
  it.each(['', '*', 'https://app.example.com/path', 'http://app.example.com', 'https://user:password@app.example.com'])('rejects unsafe or missing browser origin %s', (origin) => expect(() => validateProductionEnvironment({ ...valid(), CORS_ORIGINS: origin })).toThrow());
  it('rejects missing secrets before serving requests', () => expect(() => validateProductionEnvironment({ ...valid(), JWT_ADMIN_SECRET: '' })).toThrow('JWT_ADMIN_SECRET'));
  it('rejects shared student/admin signing keys', () => expect(() => validateProductionEnvironment({ ...valid(), JWT_ADMIN_SECRET: valid().JWT_USER_SECRET })).toThrow('different'));
  it('rejects missing or short DEVICE_HASH_SALT in production', () => {
    expect(() => validateProductionEnvironment({ ...valid(), DEVICE_HASH_SALT: '' })).toThrow('DEVICE_HASH_SALT');
    expect(() => validateProductionEnvironment({ ...valid(), DEVICE_HASH_SALT: 'short' })).toThrow('DEVICE_HASH_SALT');
  });
});
