import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, join, relative } from 'node:path';
const root = resolve(import.meta.dirname, '../..');
const app = join(root, 'apps/mobile/src/app');
function files(dir) { return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => entry.isDirectory() ? files(join(dir, entry.name)) : [join(dir, entry.name)]); }
test('every student deep link is covered by the root session gate', () => {
  // Referral invites must open before sign-in and preserve the code through registration.
  const publicOrSeparatelyGated = new Set(['_layout', '+html', '+not-found', 'index', 'onboarding', 'join']);
  const source = readFileSync(join(root, 'apps/mobile/src/lib/routes.ts'), 'utf8');
  const routes = JSON.parse(source.match(/STUDENT_ROUTES = (\[[^;]+\]) as const/)[1]);
  const expected = files(app).filter((path) => path.endsWith('.tsx')).map((path) => relative(app, path).slice(0, -4)).filter((route) => !route.split('/').some((part) => part.startsWith('(')) && !publicOrSeparatelyGated.has(route));
  assert.deepEqual([...routes].sort(), expected.sort());
  const layout = readFileSync(join(app, '_layout.tsx'), 'utf8');
  assert.match(layout, /Stack\.Protected guard=\{!!user\?\.onboarded\}/);
  assert.match(layout, /STUDENT_ROUTES\.map/);
});
test('screen alerts use the web-compatible confirmation adapter', () => {
  for (const file of files(join(root, 'apps/mobile/src')).filter((path) => /\.tsx?$/.test(path) && !path.endsWith('/lib/alert.tsx'))) {
    const source = readFileSync(file, 'utf8');
    const imports = [...source.matchAll(/import\s*\{([^}]+)\}\s*from ['"]react-native['"]/g)];
    assert.equal(imports.some(([, names]) => /\bAlert\b/.test(names)), false, relative(root, file));
  }
});
