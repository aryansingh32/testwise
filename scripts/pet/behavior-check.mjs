import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const require=createRequire(import.meta.url);const ts=require('../../node_modules/typescript');
const code=ts.transpile(readFileSync('apps/mobile/src/pet/behavior.ts','utf8'),{module:ts.ModuleKind.CommonJS});
const exports={};new Function('exports',code)(exports);const {PetBehaviorEngine}=exports;
const engine=new PetBehaviorEngine();engine.request('GREETING');const old=engine.getSnapshot().token;engine.request('THINKING',30);engine.complete(old);assert.equal(engine.getSnapshot().state,'THINKING');assert.equal(engine.request('CELEBRATING',20),false);engine.setBlocked(true);assert.equal(engine.getSnapshot().state,'HIDDEN');assert.equal(engine.request('GREETING'),false);engine.setBlocked(false);assert.equal(engine.request('GREETING'),true);engine.complete(engine.getSnapshot().token);assert.equal(engine.getSnapshot().state,'JUMPING');engine.request('HIDDEN',100);assert.equal(engine.request('PEEKING',10),true);console.log('PASS: cancellation, priority, gameplay blocking, greeting and recall transitions');
