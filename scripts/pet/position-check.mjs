import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const ts = require('../../node_modules/typescript');

function loadTs(filePath) {
  const cache = {};
  function run(p) {
    if (cache[p]) return cache[p].exports;
    const mod = { exports: {} };
    cache[p] = mod;
    const src = readFileSync(p, 'utf8');
    const code = ts.transpile(src, { module: ts.ModuleKind.CommonJS, resolveJsonModule: true, esModuleInterop: true });
    const localRequire = (spec) => {
      if (spec.startsWith('.')) {
        const resolved = join(dirname(p), spec);
        if (spec.endsWith('.json')) {
          const data = JSON.parse(readFileSync(resolved, 'utf8'));
          return { __esModule: true, default: data, ...data };
        }
        return run(`${resolved}.ts`);
      }
      return require(spec);
    };
    new Function('exports', 'require', 'module', code)(mod.exports, localRequire, mod);
    return mod.exports;
  }
  return run(filePath);
}

const pos = loadTs('apps/mobile/src/pet/position.ts');

for (const width of [320, 393, 768, 1115, 1440]) {
  const viewport = { x: 0, y: 24, width, height: 796 };
  for (const x of [8, width - 72]) {
    for (const y of [40, 380, 730]) {
      const p = pos.speechPlacement({ x, y, width: 64, height: 64 }, viewport, { width: 244, height: 140 }, null);
      assert(p);
      assert(p.x >= 8);
      assert(p.x + 244 <= width - 8);
      assert(p.y >= 32);
      assert(p.y + 140 <= 812);
    }
  }
  const target = { x: 8, y: 500, width: width - 16, height: 200 };
  const p = pos.speechPlacement({ x: width - 72, y: 730, width: 64, height: 64 }, viewport, { width: 244, height: 140 }, target);
  assert.equal(p, null, 'defer dialogue when every placement overlaps the target');

  // Verify upper, middle and lower-right peek coordinates stay properly flush on right edge without overflow.
  const u = pos.peekZoneY('upper-right', 800, 96, 0, 0);
  const m = pos.peekZoneY('middle-right', 800, 96, 0, 0);
  const l = pos.peekZoneY('lower-right', 800, 96, 0, 0);
  assert(u < m && m < l, `Peek zones ordered vertically: ${u} < ${m} < ${l}`);
  const px = pos.rightEdgePeekX(width, 96, false);
  assert(px < width && px > width - 96, `Flush right-edge peek coordinate ${px} for width ${width}`);
  const hx = pos.hidingSlideTargetX(width, 96, false);
  assert(hx < width && hx > px, `Corner_Hiding hides character past edge (${hx} > ${px})`);
}

console.log('PASS: bubble bounds, target avoidance, and 3-zone peeking/hiding coordinates across five widths');
