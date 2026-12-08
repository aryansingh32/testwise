const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

const root = path.resolve(__dirname, '../..');
const apiRequire = Module.createRequire(path.join(root, 'apps/api/package.json'));
const resolveFilename = Module._resolveFilename;
Module._resolveFilename = function (request, ...args) {
  if (request === '@testwise/shared') return path.join(process.env.AUDIT_SHARED_EMIT, 'index.js');
  return resolveFilename.call(this, request, ...args);
};
apiRequire('reflect-metadata');
const { NestFactory } = apiRequire('@nestjs/core');
const { AppModule } = require(path.join(process.env.AUDIT_API_EMIT, 'app.module.js'));
const { PrismaService } = require(path.join(process.env.AUDIT_API_EMIT, 'common/prisma.service.js'));
const ts = require(path.join(root, 'node_modules/typescript'));
const loaded = new Map();

function loadPetModule(file) {
  if (loaded.has(file)) return loaded.get(file).exports;
  const module = { exports: {} };
  loaded.set(file, module);
  const code = ts.transpile(readFileSync(file, 'utf8'), { module: ts.ModuleKind.CommonJS, esModuleInterop: true });
  const localRequire = (request) => request.startsWith('.')
    ? (request.endsWith('.json') ? require(path.resolve(path.dirname(file), request)) : loadPetModule(path.resolve(path.dirname(file), request + '.ts')))
    : require(request);
  new Function('require', 'module', 'exports', code)(localRequire, module, module.exports);
  return module.exports;
}

(async () => {
  const app = await NestFactory.create(AppModule, { rawBody: true, logger: ['error', 'warn'], abortOnError: false });
  try {
    await app.listen(0, '127.0.0.1');
    const origin = await app.getUrl();
    async function call(route, method = 'GET', data, token) {
      const headers = {};
      if (token) headers.authorization = 'Bearer ' + token;
      if (data) headers['content-type'] = 'application/json';
      const res = await fetch(origin + route, { method, headers, body: data && JSON.stringify(data) });
      return { status: res.status, body: await res.json() };
    }
    const guest = await call('/v1/pet/me');
    console.log('Guest GET /v1/pet/me', guest.status);
    assert.equal(guest.status, 401);
    const register = await call('/v1/auth/register', 'POST', {
      email: 'student@fixture.invalid', displayName: 'Fixture Student',
      password: 'fixture-passphrase-01',
    });
    console.log('Register standard fixture user', register.status);
    if (register.status !== 201) throw new Error(JSON.stringify(register.body));
    const token = register.body.accessToken;
    assert.ok(token);
    const first = await call('/v1/pet/preferences', 'PUT', {
      hidden: true, reducedMotion: true, promotionsDisabled: true, personalizationConsent: false, telemetryConsent: false,
    }, token);
    console.log('Initial preference update', first.status, first.body);
    assert.equal(first.status, 200);
    const prisma = app.get(PrismaService);
    const consent = async () => (await prisma.$queryRaw`SELECT "personalizationConsent", "telemetryConsent" FROM "PetPreference"`)[0];
    console.log('Consent SQL after explicit opt-out', await consent());
    const second = await call('/v1/pet/preferences', 'PUT', { muted: true }, token);
    const persisted = await call('/v1/pet/me', 'GET', undefined, token);
    console.log('Single-field preference update', second.status, second.body);
    console.log('Preferences after readback', persisted.status, persisted.body.preferences);
    assert.equal(second.status, 200);
    assert.equal(persisted.status, 200);
    const preserved = persisted.body.preferences;
    console.log('Sibling preferences survived', preserved.hidden && preserved.reducedMotion && preserved.promotionsDisabled);
    console.log('Consent in readback', Object.hasOwn(preserved, 'personalizationConsent'), Object.hasOwn(preserved, 'telemetryConsent'));
    console.log('Consent SQL after unrelated change', await consent());
    const context = await call('/v1/pet/context', 'GET', undefined, token);
    console.log('Context status and keys', context.status, Object.keys(context.body));
    assert.equal(context.status, 200);
    const shared = require('@testwise/shared');
    const sourcePet = path.join(root, 'apps/mobile/src/pet');
    const { deriveHomePageContextEvents } = loadPetModule(path.join(sourcePet, 'intelligence.ts'));
    const { promotionDecision } = loadPetModule(path.join(sourcePet, 'promotionPolicy.ts'));
    const settings = { ...shared.PET_DEFAULT_CONFIG, promotionsEnabled: false };
    const promoContext = {
      ...context.body,
      promotions: { ads: [{ active: true, id: 'fixture-hero', placement: 'HERO_CAROUSEL', titleEn: 'Fixture banner', targetRoute: '/store' }] },
    };
    const spotlight = deriveHomePageContextEvents(promoContext, settings, null).find(event => event.ruleId === 'hero_carousel_spotlight');
    assert.ok(spotlight);
    const gate = { enabled: false, optedOut: true, authorized: false, route: '/home', context: promoContext };
    console.log('Hero spotlight decision with promotions disabled and opted out', promotionDecision(spotlight, gate));
    console.log('Legacy ad decision under the same policy', promotionDecision({ ...spotlight, ruleId: 'ad_promoted' }, gate));
    const profile = await call('/v1/pet/psychology', 'GET', undefined, token);
    console.log('Fresh psychology status and traits', profile.status, Object.keys(profile.body?.traits ?? {}));
    assert.equal(profile.status, 200);
    assert.equal(Object.keys(profile.body?.traits ?? {}).length, 8);
  } finally {
    await app.close();
    console.log('Loopback fixture closed');
  }
})().then(() => process.exit(0), (error) => {
  console.error(error);
  process.exit(1);
});
