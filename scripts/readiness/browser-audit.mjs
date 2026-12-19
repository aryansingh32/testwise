// Local production-bundle audit. All API responses are fixtures; no live API or database is accessed.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, readdirSync, existsSync, statSync } from 'node:fs';
import { resolve, extname, join } from 'node:path';
import { tmpdir } from 'node:os';
const root = resolve(import.meta.dirname, '../..');
const require = createRequire(import.meta.url);
const wsPackage = readdirSync(join(root, 'node_modules/.pnpm')).filter((p) => p.startsWith('ws@8.')).sort().at(-1);
const WebSocket = require(join(root, 'node_modules/.pnpm', wsPackage, 'node_modules/ws'));
const { CONFIG_REGISTRY } = require(join(root, 'packages/shared/dist/index.js'));
const config = Object.fromEntries(Object.entries(CONFIG_REGISTRY).filter(([, value]) => value.public).map(([key, value]) => [key, value.default]));
const output = resolve(root, process.env.AUDIT_OUTPUT ?? 'docs/readiness/browser');
mkdirSync(output, { recursive: true });
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
function staticServer(directory, { port = 0, script = '' } = {}) {
  const server = createServer((req, res) => {
    let path = resolve(directory, '.' + decodeURIComponent(new URL(req.url, 'http://localhost').pathname));
    if (!path.startsWith(directory + '/') || !existsSync(path) || statSync(path).isDirectory()) path = join(directory, 'index.html');
    const types = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.png': 'image/png' };
    res.writeHead(200, { 'content-type': types[extname(path)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    const body = readFileSync(path);
    res.end(script && extname(path) === '.html' ? body.toString().replace('<head>', `<head><script>${script}</script>`) : body);
  });
  return new Promise((r) => server.listen(port, '127.0.0.1', () => r(server)));
}
class CDP {
  constructor(url) {
    this.ws = new WebSocket(url); this.next = 1; this.pending = new Map(); this.events = new Map();
    this.ws.on('message', (raw) => { const m = JSON.parse(raw); if (m.id) { const p = this.pending.get(m.id); this.pending.delete(m.id); m.error ? p?.reject(new Error(JSON.stringify(m.error))) : p?.resolve(m.result); } else for (const cb of this.events.get(m.method) ?? []) cb(m.params); });
    this.ready = new Promise((r, reject) => { this.ws.once('open', r); this.ws.once('error', reject); });
  }
  on(event, cb) { this.events.set(event, [...(this.events.get(event) ?? []), cb]); }
  async call(method, params = {}) { await this.ready; const id = this.next++; return new Promise((resolve, reject) => { this.pending.set(id, { resolve, reject }); this.ws.send(JSON.stringify({ id, method, params })); }); }
  async evaluate(expression) { const r = await this.call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.text); return r.result.value; }
}
const user = { id: 'audit-student', email: 'student@example.invalid', displayName: 'Study Student', avatarUrl: null, language: 'EN', audience: 'EXAM', classLevel: null, board: null, dateOfBirth: '2000-01-01', isMinor: false, guardianConsent: false, onboarded: true, examIds: [], streakDays: 3, xp: 165, dailyGoalQuestions: 25, targetYear: 2027, createdAt: '2026-01-01T00:00:00.000Z' };
const home = { banners: [], sections: [], tournaments: [], exams: [], leaderboard: [], continueLearning: [], missions: [], unreadNotifications: 0, xp: 165, learning: { answeredToday: 12, dailyGoalQuestions: 25, testsCompleted: 2 } };
const source = `(() => {
 const params = new URLSearchParams(location.search); const mode = params.get('audit') ?? 'student';
 window.__auditMode = mode;
 if (mode === 'motion-banners' && params.get('reveal') === 'banners') {
   const timer = setInterval(() => {
     const banners = document.querySelector('[data-testid="home-banners"]');
     if (banners) { clearInterval(timer); banners.scrollIntoView({ block:'center' }); }
   }, 100);
   setTimeout(() => clearInterval(timer), 5000);
 }
 window.__auditPerf = { lcp: null, cls: 0, inp: null, shifts: [] };
 try { new PerformanceObserver((list) => { for (const entry of list.getEntries()) window.__auditPerf.lcp = entry.startTime; }).observe({ type:'largest-contentful-paint', buffered:true }); } catch {}
 try { new PerformanceObserver((list) => { for (const entry of list.getEntries()) if (!entry.hadRecentInput) { window.__auditPerf.cls += entry.value; window.__auditPerf.shifts.push({at:entry.startTime,value:entry.value,sources:entry.sources?.map((source)=>({html:source.node?.outerHTML?.slice(0,200),previous:[source.previousRect?.x,source.previousRect?.y,source.previousRect?.width,source.previousRect?.height],current:[source.currentRect?.x,source.currentRect?.y,source.currentRect?.width,source.currentRect?.height]}))}); } }).observe({ type:'layout-shift', buffered:true }); } catch {}
 try { new PerformanceObserver((list) => { for (const entry of list.getEntries()) window.__auditPerf.inp = Math.max(window.__auditPerf.inp ?? 0, entry.duration); }).observe({ type:'event', buffered:true, durationThreshold:16 }); } catch {}
 const config = ${JSON.stringify(config)}; const user = ${JSON.stringify(user)};
 if (mode === 'hi') user.language = 'HI'; if (mode === 'onboarding') user.onboarded = false;
 if (mode.startsWith('coin-duels-')) {
   config['features.flags'].duels = true;
   config['wallet.settings'].enabled = true;
   config['duels.paid'].enabled = true;
   config['duels.paid'].entrySource = mode === 'coin-duels-earned' ? 'EARNED_ONLY' : 'ANY';
   if (mode === 'coin-duels-minor') user.isMinor = true;
   if (mode === 'coin-duels-hindi') user.language = 'HI';
 }
 if (mode === 'extreme') { user.displayName = 'A'.repeat(180); user.xp = 999999999999999; user.streakDays = 999999999999999; }
 localStorage.removeItem('tw_session'); localStorage.removeItem('tw_admin_session');
 ${process.env.AUDIT_THEME === 'dark' ? "localStorage.setItem('testwise-admin-appearance','dark');" : "localStorage.removeItem('testwise-admin-appearance');"}
 if (!['guest','broken','register-pref-outage'].includes(mode)) localStorage.setItem('tw_session', JSON.stringify({ accessToken: 'fixture-access', refreshToken: 'fixture-refresh' }));
 if (mode === 'broken') localStorage.setItem('tw_session', '{invalid');
 if (mode.startsWith('admin')) localStorage.setItem('tw_admin_session', JSON.stringify(mode === 'admin-broken' ? { accessToken:'fixture-admin', refreshToken:'fixture-refresh', admin:{ id:'audit-admin', email:'admin@example.invalid', name:'Audit Admin', role:'SUPER_ADMIN', permissions:'invalid' } } : { accessToken:'fixture-admin', refreshToken:'fixture-refresh', admin:{ id:'audit-admin', email:'admin@example.invalid', name:'Audit Admin', role:'SUPER_ADMIN', permissions: mode === 'admin-denied' ? [] : ${JSON.stringify(Object.values(require(join(root,'packages/shared/dist/index.js')).Permission))} }}));
 const nativeFetch = window.fetch.bind(window); window.__auditCalls = [];
 window.fetch = async (input, init) => {
   const url = typeof input === 'string' ? input : input.url; const path = new URL(url, location.href).pathname;
   if (!path.startsWith('/v1/')) return nativeFetch(input, init);
   window.__auditCalls.push({ path, method: init?.method ?? 'GET' });
   let body; let status = 200;
   if(path === '/v1/app/config') body = config;
   else if(path === '/v1/auth/register' && window.__auditMode === 'register-pref-outage') body = { accessToken:'fixture-new-access', refreshToken:'fixture-new-refresh', expiresIn:3600, user:{...user,language:'HI',onboarded:false} };
   else if(path === '/v1/me' && window.__auditMode === 'session-outage') { status = 503; body = { message:'Fixture outage', requestId:'audit-session-outage' }; }
   else if(path === '/v1/me') body = user;
   else if(path === '/v1/me/preferences' && ['language-failure','register-pref-outage'].includes(window.__auditMode) && (init?.method ?? 'GET') === 'PATCH') { status = 503; body = { message:'Fixture preference outage', requestId:'audit-language-outage' }; }
   else if(path === '/v1/home') {
     body = ${JSON.stringify(home)};
     if (mode === 'motion-banners') body.banners = ['Practice round', 'Tournament season', 'Review your results'].map((titleEn, i) => ({ id:'audit-banner-'+i, titleEn, titleHi:null, tagEn:null, subtitleEn:null, ctaEn:null, color:'#24355A', imageUrl:null, linkType:'NONE', linkTarget:null }));
     if (mode.startsWith('event-ads-')) {
       body.continueLearning = [{ id:'sample-series', kind:'SERIES', titleEn:'Sample exam series', titleHi:null, color:'#24355A', progress:1, total:3, attemptId:null, seriesSlug:'sample-series' }];
       body.eventAds = mode === 'event-ads-live' ? [{ id:'audit-event', tagEn:'Olympiad', titleEn:'Winter Olympiad', titleHi:null, tagHi:null, subtitleEn:'Registration open', subtitleHi:null, ctaEn:'Event details', ctaHi:null, color:'#24355A', imageUrl:null, linkType:'TOURNAMENT', linkTarget:'winter-olympiad', activeForMs:5000 }] : [];
     }
   }
   else if(path === '/v1/catalog/exams') body = [];
   else if(path === '/v1/wallet') body = window.__auditMode === 'extreme' ? { wallet: { purchased: 9999999999999, earned: 0, held: 0, available: 9999999999999, withdrawable: 0, frozen: false, frozenReason: null, coinValuePaise: 10 }, settings: config['wallet.settings'] } : { wallet: { purchased: 500, earned: 100, held: 0, available: 600, withdrawable: 100, frozen: false, frozenReason: null, coinValuePaise: 10 }, settings: config['wallet.settings'] };
   else if (mode === 'tournament-room-audit' && path.startsWith('/v1/tournaments/fixture')) {
     const start = new Date(Date.now() + 600_000).toISOString();
     if (path.endsWith('/me')) {
       body = { registration:null, eligible:true, canRegister:true, canCancel:false, canStart:false, attempt:null, resultAvailable:false };
     } else if (path.endsWith('/rooms')) {
       const firstTaken = Boolean(window.__auditTakeSeat);
       const slots = [1, 2, 3, 4].map((slotNumber) => ({
         id:'tournament-seat-'+slotNumber, slotNumber, side:slotNumber <= 2 ? 'A' : 'B',
         status:firstTaken && slotNumber === 1 ? 'BOOKED' : 'AVAILABLE',
       }));
       body = [{ id:'test-war-room', roomNumber:1, title:'Room One', teamSize:'2vs2', playersPerSide:2,
         maxPlayers:4, bookedCount:firstTaken ? 1 : 0, sideACount:firstTaken ? 1 : 0, sideBCount:0,
         startsAt:start, status:'OPEN', slots }];
     } else {
       body = { id:'test-war-fixture', slug:'fixture', titleEn:'Practice Test War', titleHi:null, status:'REG_OPEN',
         format:'DUEL', entryMode:'FREE', entryFeePaise:0, rewardType:'NONE', prizePoolPaise:0, maxParticipants:4,
         participantCount:0, registrationOpensAt:new Date(Date.now()-600_000).toISOString(), registrationClosesAt:start,
         startsAt:start, endsAt:new Date(Date.now()+1_800_000).toISOString(), durationMinutes:20, questionCount:10,
         bannerColor:'#1E3A8A', isTeamEvent:true, teamSize:'2vs2', roomCount:1, refundOnTie:true, minParticipants:2,
         eligibility:{}, prizeTiers:[], ruleChanges:[], winnerCount:1,
         descriptionEn:'Each opponent answers the same questions. '.repeat(10) };
     }
   }
   else if(path === '/v1/compete/bootstrap') {
     body = { eligibility: { quizBattleAllowed:true, stakeDuelAllowed:true, isMinor:user.isMinor }, wallet: { available:true, totalCoins:600, earnedCoins:100 } };
   }
   else if (mode === 'coin-duels-register' && path === '/v1/duels/paid/offers/fixture-duel/join') {
     body = { roomId:'fixture-stake-room', teamSize:'1vs1', seq:1, status:'WAITING', startsAt:new Date(Date.now()+600_000).toISOString() };
   }
   else if (mode.startsWith('coin-duels-') && path === '/v1/duels/paid/rooms/fixture-stake-room/join') {
     body = { roomId:'fixture-stake-room', teamSize:'2vs2', seq:1, status:'WAITING', startsAt:new Date(Date.now()+600_000).toISOString() };
   }
   else if(path === '/v1/duels/paid') {
     const filters = new URL(url, location.href).searchParams;
     const startsAt = new Date(Date.now() + 600_000).toISOString();
     const solo = filters.get('teamSize') === '1vs1';
     const teamSize = solo ? '1vs1' : '2vs2';
     const size = solo ? 1 : 2;
     const mine = filters.has('mine') && mode === 'coin-duels-short';
     const room = { id:'fixture-stake-room', seq:1, teamSize, playersPerSide:size, maxPlayers:size*2,
       filledPlayers:mine ? 3 : 0, sideACount:mine ? 1 : 0, sideBCount:mine ? 2 : 0, startsAt, status:mine ? 'WAITING' : 'OPEN', seats:[],
       ...(!solo && { teams:{ A:{ name:'Comets',color:'#93C5FD' }, B:{ name:'Falcons',color:'#FCD34D' } }, minimumHumans:1 }),
       ...(mine && { humanCounts:{ A:1, B:2 }, departureCancels:{ A:true, B:false }, projectedWinCoins:{ A:360, B:180 }, mySeat:{ side:'A',slotNumber:1 } }),
     };
     body = mode.startsWith('coin-duels-') && (!filters.has('mine') || mine) && (!filters.has('teamSize') || ['1vs1','2vs2'].includes(filters.get('teamSize')))
       ? [{ id:'fixture-duel', titleEn:'Practice matchup', titleHi:'अभ्यास मुकाबला', teamSize, playersPerSide:size, entryCoins:120,
         prizeCoins:size*200, prizePerWinnerCoins:200, questionCount:3, secondsPerQuestion:8, examName:null, openRooms:1, waitingRooms:0,
         eligible:true, myRoom:mine ? { id:room.id, seq:1, status:'WAITING', startsAt, side:'A', slotNumber:1 } : null,
         startsAt, nextStartsAt:startsAt, registrationCutoffMinutes:0, roomsList:[room] }]
       : [];
   }
   else if (mode === 'admin-stake-duels' && path === '/v1/admin/duels/stats') {
     body = { duelsLast24h:0, activeNow:0, botShareLast24h:0, humanWinRateVsBots:0, totalFinished:0, players:0 };
   }
   else if (mode === 'admin-stake-duels' && ['/v1/admin/duels','/v1/admin/duels/bots'].includes(path)) body = [];
   else if(path === '/v1/admin/paid-duels' && mode === 'admin-stake-duels') {
     const startsAt = new Date(Date.now() + 600_000).toISOString();
     body = [{ id:'team-fixture', titleEn:'Scheduled team match', teamSize:'4vs4', playersPerSide:4,
       status:'LIVE', entryCoins:100, prizeCoins:640, prizePerWinnerCoins:160, feeCoins:160, questionCount:5,
       secondsPerQuestion:20, startsAt, nextStartsAt:startsAt, roomIntervalMinutes:5, registrationCutoffMinutes:0,
       teamRules:{ allowedVacancies:1, fillWithBots:false }, escrowCoins:0, feesCoins:0, eligibility:{}, openRooms:1,
       waitingRooms:0, playingRooms:0, finishedRooms:0, cancelledRooms:0, createdAt:startsAt,
       rooms:[{ id:'team-room', seq:1, status:'OPEN', teamSize:'4vs4', playersPerSide:4, startsAt, seats:[],
         teams:{ A:{name:'Comets',color:'#93C5FD'}, B:{name:'Falcons',color:'#FCD34D'} } }]
     }];
   }
   else if(path.startsWith('/v1/admin/paid-duels/') && mode === 'admin-stake-duels') body = { ok:true };
   else if(path === '/v1/admin/cms/banners' && mode === 'admin-event-ads') body = [];
   else if(path === '/v1/admin/cms/sections' && mode === 'admin-event-ads') body = [];
   else if(path === '/v1/wallet/packs') body = [{ id:'fixture-pack', titleEn:'Practice pack', titleHi:'अभ्यास पैक', coins:1000, bonusCoins:0, pricePaise:10000, badgeEn:null, badgeHi:null, active:true, sortOrder:0 }];
   else if(path === '/v1/wallet/topup' && window.__auditMode === 'payment-pending' && (init?.method ?? 'GET') === 'POST') body = { order:{ id:'audit-order', receiptNo:'TW-AUDIT-1', kind:'COIN_TOPUP', descriptionEn:'Practice pack', amountPaise:10000, discountPaise:0, couponCode:null, status:'CREATED', provider:'RAZORPAY', providerPaymentId:null, paidAt:null, createdAt:'2026-11-29T00:00:00.000Z', refunds:[] }, provider:'RAZORPAY', providerOrderId:'order_audit', checkoutUrl:'https://checkout.example.invalid', keyId:'fixture-key', currency:'INR', amountPaise:10000, completed:false };
   else if(path === '/v1/me/orders/audit-order') body = { id:'audit-order', receiptNo:'TW-AUDIT-1', kind:'COIN_TOPUP', descriptionEn:'Practice pack', amountPaise:10000, discountPaise:0, couponCode:null, status:'CREATED', provider:'RAZORPAY', providerPaymentId:null, paidAt:null, createdAt:'2026-11-29T00:00:00.000Z', refunds:[] };
   else if(path === '/v1/wallet/transactions' && ['wallet-heavy', 'wallet-filtered'].includes(mode)) {
     const all = Array.from({length:mode === 'wallet-filtered' ? 51 : 500},(_,i) => {
       const held = mode === 'wallet-filtered' && i === 50;
       return {id:'audit-txn-'+i,type:held?'REDEEM_HOLD':'TOPUP',purchasedDelta:held?-10:10,earnedDelta:0,heldDelta:held?10:0,memo:'History item '+i,refType:null,refId:null,createdAt:new Date(Date.UTC(2026,10,29)-i*1000).toISOString()};
     });
     const before = new URL(url,location.href).searchParams.get('before'); const start=before?all.findIndex((row)=>row.createdAt<before):0;
     body = start<0?[]:all.slice(start,start+50);
   }
   else if(path === '/v1/wallet/transactions' || path === '/v1/wallet/rewards') body = [];
   else if(path === '/v1/attempts/fixture' && mode === 'motion-exam') {
     const now = new Date();
     body = { attemptId:'fixture', testId:'audit-test', tournamentId:null, titleEn:'Audit practice', titleHi:null, status:'IN_PROGRESS', language:'EN', allowLanguageSwitch:false, begun:true,
       serverNow:now.toISOString(), startedAt:now.toISOString(), deadlineAt:new Date(now.getTime()+300000).toISOString(), questionCount:2, totalMarks:2, durationMinutes:5, sections:[], answers:[], proctor:null,
       questions:[1,2].map((i)=>({ id:'audit-question-'+i, sectionId:'section', type:'MCQ_SINGLE', textEn:'Audit question '+i, textHi:null, imageUrl:null, marks:1, negativeMarks:0,
         options:[{ label:'A', textEn:'First choice', textHi:null },{ label:'B', textEn:'Second choice', textHi:null }] })) };
   }
   else if(path.startsWith('/v1/attempts/fixture/') && mode === 'motion-exam') body = { autoSubmitted:false };
   else if(path === '/v1/admin/users' && window.__auditMode === 'admin-extreme') body = { items:[{ id:'audit-long-user', email:'student-with-a-long-address@example.invalid', displayName:'A'.repeat(180), audience:'EXAM', classLevel:null, language:'EN', status:'ACTIVE', authProvider:'EMAIL', onboardedAt:'2026-01-01T00:00:00.000Z', createdAt:'2026-01-01T00:00:00.000Z', streakDays:999999999999999 }], total:1, page:1, pageSize:20 };
   else if(path === '/v1/admin/users' && window.__auditMode === 'admin-wallet-search') body = { items:[], total:0, page:1, pageSize:10 };
   else if(path === '/v1/admin/proctor/overview' && window.__auditMode === 'admin-proctor-live') body = { liveConfigured:true, totals:{openFlags:0,criticalFlags:0,activeSessions:1}, tournaments:[], tests:[] };
   else if(path === '/v1/admin/proctor/sessions' && window.__auditMode === 'admin-proctor-live') body = [{ id:'audit-proctor-session', attemptId:'audit-attempt', mode:'LIVE', status:'ACTIVE', user:{id:'audit-student',displayName:'Audit Student',email:'student@example.invalid',status:'ACTIVE'}, tournament:null, device:null, integrity:null, consent:null, network:null, features:null, attestation:null, attestedAt:null, riskScore:0, trust:100, trustBand:'OK', leftAppCount:0, risk:'LOW', warningCount:0, flagCount:0, openFlags:0, online:true, appState:'active', questionIndex:0, answered:0, totalQuestions:10, faces:1, snapshotUrl:null, snapshotAt:null, lastSeenAt:null, live:false, startedAt:'2026-11-29T00:00:00Z', deadlineAt:'2026-11-29T01:00:00Z' }];
   else if(path === '/v1/admin/proctor/sessions/audit-proctor-session' && window.__auditMode === 'admin-proctor-live') body = { id:'audit-proctor-session', attemptId:'audit-attempt', mode:'LIVE', status:'ACTIVE', user:{id:'audit-student',displayName:'Audit Student',email:'student@example.invalid',status:'ACTIVE'}, tournament:null, device:null, integrity:null, consent:null, network:null, features:null, attestation:null, attestedAt:null, riskScore:0, trust:100, trustBand:'OK', leftAppCount:0, risk:'LOW', warningCount:0, flagCount:0, openFlags:0, online:true, appState:'active', questionIndex:0, answered:0, totalQuestions:10, faces:1, snapshotUrl:null, snapshotAt:null, lastSeenAt:null, live:false, startedAt:'2026-11-29T00:00:00Z', deadlineAt:'2026-11-29T01:00:00Z', flags:[], actions:[], snapshots:[], consentAt:'2026-11-29T00:00:00Z', consentVersion:'1' };
   else if(path === '/v1/admin/proctor/sessions/audit-proctor-session/live' && window.__auditMode === 'admin-proctor-live') { status=400; body={message:'Fixture stream unavailable'}; }
   else if(path.endsWith('/exam.integrity/preview')) body = { value: JSON.parse(init.body).value };
   else if(path.endsWith('/exam.integrity/history')) body = [{ id:'history-fixture', version:1, oldValue:null, newValue:${JSON.stringify(CONFIG_REGISTRY['exam.integrity'].default)}, changedById:'audit-admin', createdAt:'2026-11-01T00:00:00Z' }];
   else if(path.endsWith('/exam.integrity/restore')) body = { version:3 };
   else if(path === '/v1/admin/config/exam.integrity' && (init?.method ?? 'GET') === 'PUT' && window.__auditMode === 'config-conflict') { status = 409; body = { message:'This setting changed since you opened it. Reload the current version before saving.' }; }
   else if(path === '/v1/admin/config') {
     body = ${JSON.stringify(Object.entries(CONFIG_REGISTRY).map(([key,entry])=>({ key, label:entry.label, description:entry.description, public:entry.public, value:entry.default, default:entry.default, version:0, updatedAt:null })))};
     if(window.__auditMode === 'config-current') { const current=body.find((item)=>item.key==='exam.integrity'); current.version=1; current.value={...current.value,gracePeriodSeconds:25}; }
   }
   else { status = window.__auditMode === 'outage' ? 503 : 404; body = { message:'Fixture data not found', requestId:'audit-fixture' }; }
   return new Response(JSON.stringify(body), {status, headers:{'content-type':'application/json'}});
 };
 window.WebSocket = class { constructor() { this.readyState=3; setTimeout(()=>this.onerror?.(new Event('error')),0); } addEventListener(){} removeEventListener(){} send(){} close(){} };
})();`;
if (process.env.AUDIT_PREVIEW_PORT) {
  const app = process.env.AUDIT_PREVIEW_APP === 'mobile' ? 'mobile' : 'admin';
  const directory = app === 'mobile' ? resolve(process.env.AUDIT_MOBILE_DIR ?? join(root, 'apps/mobile/dist-readiness')) : join(root, 'apps/admin/dist');
  const server = await staticServer(directory, { port: Number(process.env.AUDIT_PREVIEW_PORT), script: source });
  console.log(`Fixture preview listening on http://127.0.0.1:${server.address().port}`);
  await new Promise((done) => server.once('close', done));
  process.exit(0);
}
const resultPath = join(output, 'results.json');
const previous = existsSync(resultPath) ? JSON.parse(readFileSync(resultPath, 'utf8')) : null;
const identity = (r) => `${r.app}:${r.path}:${r.mode}:${r.width ?? ''}:${r.height ?? 900}`;
const results = process.env.AUDIT_RESUME === '1' ? [...new Map((previous?.results ?? []).map(r=>[identity(r),r])).values()] : [];
let complete = false;
let chrome, mobileServer, adminServer, cdp;
try {
  mobileServer = process.env.AUDIT_MOBILE_PORT
    ? { address: () => ({ port: Number(process.env.AUDIT_MOBILE_PORT) }), close() {} }
    : await staticServer(process.env.AUDIT_MOBILE_DIR ? resolve(process.env.AUDIT_MOBILE_DIR) : join(root, 'apps/mobile/dist-readiness'));
  adminServer = await staticServer(join(root, 'apps/admin/dist'));
  const profile = mkdtempSync(join(tmpdir(), 'testwise-browser-'));
  chrome = spawn(process.env.CHROME_BIN ?? 'google-chrome', ['--headless=new','--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--no-default-browser-check','--remote-debugging-port=0',`--user-data-dir=${profile}`,'about:blank'], {stdio:['ignore','ignore','pipe']});
  let browserURL;
  await new Promise((done, reject) => { const timer = setTimeout(() => reject(new Error('Chrome did not start')),20000); chrome.stderr.on('data', (raw) => { const match=String(raw).match(/DevTools listening on (ws:\/\/[^\s]+)/); if(match) { browserURL=match[1];clearTimeout(timer);done(); } }); chrome.once('error',reject); });
  const browser = new CDP(browserURL); const target = await browser.call('Target.createTarget', {url:'about:blank'});
  const targets = await (await fetch(new URL('/json/list', browserURL.replace('ws:','http:')))).json();
  cdp = new CDP(targets.find((t) => t.id === target.targetId).webSocketDebuggerUrl);
  const exceptions=[]; cdp.on('Runtime.exceptionThrown', (r)=>exceptions.push(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text));
  await cdp.call('Runtime.enable'); await cdp.call('Page.enable'); await cdp.call('Network.enable');
  await cdp.call('Network.setBlockedURLs', { urls:['https://*','wss://*','http://localhost:4000/*'] });
  await cdp.call('Page.addScriptToEvaluateOnNewDocument', { source });
  async function check(app, path, mode='student', width=390, shot, force=false, height=900) {
    if (process.env.AUDIT_ROUTES && !process.env.AUDIT_ROUTES.split(',').includes(`${app}:${path}`)) return;
    const existing = results.find(r => r.app===app && r.path===path && r.mode===mode && r.width===width && (r.height ?? 900)===height);
    if(existing && path!=='/privacy' && !force) return existing;
    exceptions.length=0;
    await cdp.call('Emulation.setDeviceMetricsOverride', {width,height,deviceScaleFactor:1,mobile:false});
    const port=(app==='mobile'?mobileServer:adminServer).address().port;
    const previousDocument = await cdp.evaluate('performance.timeOrigin');
    await cdp.call('Page.navigate', {url:`http://127.0.0.1:${port}${path}?audit=${mode}`});
    await pause(900);
    const pageIsReady = `performance.timeOrigin !== ${previousDocument}
      && !!document.body?.innerText.trim()
      && document.body.innerText.trim() !== 'Loading page…'
      && !document.querySelector('[data-testid="initial-boot-loader"]')`;
    let ready = await cdp.evaluate(pageIsReady);
    for (let attempt = 0; attempt < 40 && !ready; attempt++) {
      await pause(250);
      ready = await cdp.evaluate(pageIsReady);
    }
    if (mode === 'hi') {
      for (let attempt = 0; attempt < 8 && !(await cdp.evaluate(`document.body.innerText.includes('आज की प्रगति')`)); attempt++) await pause(250);
    }
    const learnerDetail = app === 'mobile' && mode === 'student' && ['/exam/fixture', '/orders/fixture', '/result/fixture', '/series/fixture', '/support/fixture', '/tournament/fixture', '/tournament/fixture/results'].includes(path);
    const adminDetail = app === 'admin' && mode === 'admin' && ['/finance', '/finance/orders/fixture', '/support/tickets/fixture', '/tournaments/fixture/results'].includes(path);
    if (learnerDetail || adminDetail) {
      for (let attempt = 0; attempt < 12; attempt++) {
        if (await cdp.evaluate(`document.body?.innerText.includes('Fixture data not found')`)) break;
        await pause(250);
      }
    }
    const data=await cdp.evaluate(`(() => { const nav=performance.getEntriesByType('navigation')[0], paint=performance.getEntriesByType('paint'); return {text:document.body.innerText,path:location.pathname,lang:document.documentElement.lang,overflow:document.documentElement.scrollWidth>innerWidth+1,calls:window.__auditCalls??[],perf:{fcp:paint.find(e=>e.name==='first-contentful-paint')?.startTime??null,lcp:window.__auditPerf?.lcp??null,cls:window.__auditPerf?.cls??null,inp:window.__auditPerf?.inp??null,load:nav?.loadEventEnd??null,domContentLoaded:nav?.domContentLoadedEventEnd??null,resources:performance.getEntriesByType('resource').length,heap:performance.memory?.usedJSHeapSize??null,nodes:document.querySelectorAll('*').length}} })()`);
    if (app === 'admin' && ['/security','/users/intelligence','/monitoring','/business','/incidents','/runbooks','/maintenance','/alerts','/exports','/gdpr','/payments'].includes(path)) {
      const labels = await cdp.evaluate(`[...document.querySelectorAll('main [role="tab"]')].map(tab=>tab.textContent)`);
      const startingTab = await cdp.evaluate(`document.querySelector('main [role="tab"][aria-selected="true"]')?.textContent`);
      data.tabChecks = [];
      for (const label of labels) {
        await cdp.evaluate(`(() => { const tab = [...document.querySelectorAll('main [role="tab"]')].find(tab=>tab.textContent === ${JSON.stringify(label)}); tab?.click(); })()`);
        await pause(100);
        const state = await cdp.evaluate(`({ text:document.querySelector('main')?.innerText ?? '', overflow:document.documentElement.scrollWidth>innerWidth+1 })`);
        data.tabChecks.push({label, crashed:/Something went wrong on this page|Something went wrong ·/.test(state.text), blank:!state.text.trim(), overflow:state.overflow});
      }
      if (startingTab && labels.at(-1) !== startingTab) {
        await cdp.evaluate(`[...document.querySelectorAll('main [role="tab"]')].find(tab=>tab.textContent === ${JSON.stringify(startingTab)})?.click()`);
        await pause(100);
      }
    }
    const blank=!data.text.trim();
    const crashed=/Something went wrong on this page|Something went wrong ·/.test(data.text);
    const assertions=[];
    if (!ready) assertions.push('Page did not render past its initial loading screen');
    if (data.overflow) {
      const offenders = await cdp.evaluate(`[...document.querySelectorAll('*')]
        .map(node => ({ right: node.getBoundingClientRect().right, tag: node.tagName, classes: node.getAttribute('class'), text: node.textContent?.trim().slice(0, 60) }))
        .filter(node => node.right > innerWidth + 1).sort((a, b) => b.right - a.right).slice(0, 8)`);
      console.log('Horizontal overflow', app, path, width, JSON.stringify(offenders));
    }
    for (const tab of data.tabChecks ?? []) if (tab.crashed || tab.blank || tab.overflow) assertions.push(`Tab ${tab.label}: crash=${tab.crashed}, blank=${tab.blank}, overflow=${tab.overflow}`);
    if(app==='mobile' && mode==='guest' && ['/wallet','/settings','/exam/fixture'].includes(path) && data.path!=='/intro') assertions.push('Protected route did not redirect to sign-in');
    if(app==='mobile' && mode==='broken' && data.path!=='/intro') assertions.push('Corrupted session did not recover to sign-in');
    if(app==='mobile' && mode==='session-outage' && (!data.text.includes('We couldn’t verify your saved sign-in.') || data.text.includes('Sign in'))) assertions.push('Offline profile restore was mistaken for a signed-out session');
    if(app==='admin' && mode==='admin-broken' && (!data.text.includes('Sign in') || data.calls.length)) assertions.push('Malformed admin session was accepted or triggered protected requests');
    if(mode==='hi' && (data.lang!=='hi' || !data.text.includes('आज की प्रगति'))) assertions.push('Hindi progress or document language missing');
    if(mode==='admin-denied' && (!data.text.includes('Access required') || data.calls.length)) assertions.push('Forbidden admin page loaded or fetched protected data');
    if (learnerDetail) {
      const canGoBack = await cdp.evaluate(`!!document.querySelector('[aria-label="Back"]')`);
      if (!canGoBack || !data.text.includes('Fixture data not found') || !data.text.includes('Try again')) assertions.push('Detail failure does not offer back and retry controls');
    }
    if (adminDetail) {
      const recovery = await cdp.evaluate(`document.querySelector('main')?.innerText ?? ''`);
      if (!recovery.includes('Fixture data not found') || !recovery.includes('Try again')) assertions.push('Admin request failure does not offer retry');
    }
    const result={app,path,mode,width,height,assertions,tabChecks:data.tabChecks,renderedPath:data.path,lang:data.lang,overflow:data.overflow,blank,crashed,exceptions:[...exceptions],text:data.text.slice(0,180),pageText:app==='admin'?await cdp.evaluate(`document.querySelector('main')?.innerText??document.body.innerText`):data.text,apiCalls:data.calls,perf:data.perf};
    if (app === 'mobile' && mode === 'student' && width === 375 && ['/home','/wallet'].includes(path)) result.perf.jsResources=await cdp.evaluate(`performance.getEntriesByType('resource').filter((entry)=>entry.name.includes('.js')).map((entry)=>({file:entry.name.split('/').at(-1),decodedBytes:entry.decodedBodySize,transferBytes:entry.transferSize}))`);
    if (app === 'mobile' && path === '/wallet' && width === 375) result.perf.shifts=await cdp.evaluate('window.__auditPerf.shifts');
    if(process.env.AUDIT_ALL_SCREENSHOTS === '1' && !shot) shot = `${app}-${mode}-${width}x${height}-${path.replace(/[^a-zA-Z0-9]/g,'_')}`;
    if(process.env.AUDIT_SETTINGS_INTERACTIONS === '1' && app === 'admin' && path === '/settings' && mode === 'admin' && width === 1440) shot = 'settings-desktop';
    if(process.env.AUDIT_PERF === '1' && app === 'mobile' && path === '/wallet' && mode === 'student' && (width === 375 || width === 1440)) shot = `wallet-${width}`;
    if(shot) { const image=await cdp.call('Page.captureScreenshot',{format:'png'});writeFileSync(join(output,shot+'.png'),Buffer.from(image.data,'base64')); }
    if(existing) results.splice(results.indexOf(existing),1,result); else results.push(result);
    writeFileSync(join(output,'results.json'),JSON.stringify({generatedAt:new Date().toISOString(),fixtureOnly:true,complete:false,results},null,2));
    console.log(`${crashed||blank||exceptions.length||data.overflow||assertions.length?'CHECK':'PASS'} ${app} ${path} ${mode} ${width}px`);
    return result;
  }
  const appRouteRoot = join(root, 'apps/mobile/src/app');
  const guestRoutes = new Set(['/intro', '/login', '/register', '/phone', '/join']);
  const mobileRoutes = readdirSync(appRouteRoot, { recursive: true })
    .filter((file) => file.endsWith('.tsx') && !/(^|\/)(_layout|\+html)\.tsx$/.test(file))
    .map((file) => '/' + file.replace(/(?:^|\/)\([^/]+\)/g, '').replace(/\.tsx$/, '')
      .replace(/(^|\/)index$/, '').replace(/\[[^/]+\]/g, 'fixture').replace('\x2bnot-found', 'missing-page').replace(/^\//, ''))
    .sort();
  const adminRoutes = ['/', ...Array.from(readFileSync(join(root, 'apps/admin/src/main.tsx'), 'utf8')
    .matchAll(/<Route path="([^"]+)"/g), ([, path]) => '/' + path.replace(/:[^/]+/g, 'fixture').replace('*', 'missing-page'))];
  const allViewports = [{ width: 320, height: 740 }, { width: 375, height: 812 }, { width: 768, height: 1024 }, { width: 1024, height: 768 }, { width: 1440, height: 900 }, { width: 1680, height: 1050 }];
  const selectedWidths = process.env.AUDIT_WIDTHS?.split(',').map(Number);
  const viewports = selectedWidths?.length ? allViewports.filter((viewport) => selectedWidths.includes(viewport.width)) : allViewports;
  async function clickText(text, scope='body') {
    const clicked = await cdp.evaluate(`(() => { const buttons=[...document.querySelectorAll(${JSON.stringify(scope)}+' [role="button"], '+${JSON.stringify(scope)}+' button')]; const button=buttons.find((item)=>item.textContent.trim()===${JSON.stringify(text)}); if(!button) return false; button.click(); return true; })()`);
    if(!clicked) throw new Error('Cannot find button: '+text);
    await pause(150);
  }
  for(const viewport of viewports) for(const route of mobileRoutes) await check('mobile',route,guestRoutes.has(route) ? 'guest' : route === '/onboarding' ? 'onboarding' : 'student',viewport.width,route==='/home'?`home-${viewport.width}`:undefined,false,viewport.height);
  if (!process.env.AUDIT_ROUTES) {
  await check('mobile','/privacy','student');
  await clickText('Request account deletion');
  const confirmation = await cdp.evaluate("document.body.innerText.includes('Send a request to delete your account?')");
  await clickText('Cancel', '[role="alert"]');
  const cancelled = await cdp.evaluate("!document.body.innerText.includes('Send a request to delete your account?') && !window.__auditCalls.some((call)=>call.path.endsWith('/delete-request'))");
  await clickText('Request account deletion');
  await clickText('Request account deletion', '[role="alert"]');
  const mutationHandled = await cdp.evaluate("window.__auditCalls.filter((call)=>call.path.endsWith('/delete-request')&&call.method==='POST').length===1 && document.body.innerText.includes('Fixture data not found')");
  const oldInteraction = results.findIndex(r=>r.mode==='confirmation-interaction');
  if(oldInteraction>=0) results.splice(oldInteraction,1);
  results.push({app:'mobile',path:'/privacy',mode:'confirmation-interaction',assertions:confirmation&&cancelled&&mutationHandled?[]:['Confirmation/cancel/error recovery failed'],crashed:false,blank:false,exceptions:[],overflow:false});
  console.log(confirmation&&cancelled&&mutationHandled?'PASS web confirmation, cancellation and mutation error recovery':'CHECK web confirmation interaction');
  }
  for(const route of ['/intro','/login','/register','/phone','/join','/wallet','/settings','/exam/fixture','/missing-page']) await check('mobile',route,'guest');
  if (process.env.AUDIT_AUTH_KEYBOARD === '1') {
    const login = await check('mobile', '/login', 'guest', 320, undefined, true, 740);
    if (login) {
      const focused = await cdp.evaluate(`(() => {
        const link = document.querySelector('a[href="/register"]');
        link?.focus();
        return document.activeElement === link;
      })()`);
      await cdp.call('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
      await cdp.call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
      await pause(300);
      if (!focused || !(await cdp.evaluate(`location.pathname === '/register'`))) login.assertions.push('Enter did not open registration from the account link');
    }
  }
  await check('mobile','/onboarding','onboarding',390,'onboarding-mobile');
  if (process.env.AUDIT_ONBOARDING_INTERACTIONS === '1') {
    const choseExam = await cdp.evaluate(`(() => { const option = [...document.querySelectorAll('[role="radio"]')].find(el => el.textContent.includes('I’m preparing for an exam')); if (!option) return false; option.click(); return true; })()`);
    if (!choseExam) throw new Error('Exam audience option missing');
    await pause(150);
    await clickText('Continue');
    await clickText('Continue');
    await clickText('Add an invite code (optional)');
    const state = await cdp.evaluate(`({ text: document.body.innerText, overflow: document.documentElement.scrollWidth > innerWidth + 1 })`);
    const capture = await cdp.call('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(output, 'onboarding-age-mobile.png'), Buffer.from(capture.data, 'base64'));
    results.push({ app: 'mobile', path: '/onboarding', mode: 'optional-exam-and-referral', width: 390,
      assertions: state.text.includes('Step 3 of 3') && state.text.includes('Invite code (optional)') ? [] : ['Could not reach age and optional invite step'],
      overflow: state.overflow, blank: false, crashed: false, exceptions: [...exceptions] });
  }
  await check('mobile','/home','hi',1440,'home-hindi-desktop');
  await check('mobile','/home','hi',390,'home-hindi-mobile');
  await check('mobile','/home','student',1440,'home-desktop');
  await check('mobile','/home','extreme',390);
  await check('mobile','/profile','extreme',390);
  await check('mobile','/profile','extreme',1440);
  await check('mobile','/wallet','extreme',390);
  await check('mobile','/wallet','extreme',1440);
  if (!process.env.AUDIT_ROUTES) {
    await check('mobile','/settings','language-failure',390,undefined,true);
    const choseHindi = await cdp.evaluate("(() => { const row=[...document.querySelectorAll('[role=radio]')].find((item)=>item.innerText.includes('हिन्दी')); if(!row) return false; row.click(); return true; })()");
    await pause(300);
    const languageFailure = await cdp.evaluate("({lang:document.documentElement.lang,text:document.body.innerText})");
    const languageRecovered = choseHindi && languageFailure.lang === 'en' && languageFailure.text.includes('Fixture preference outage');
    results.push({app:'mobile',path:'/settings',mode:'language-update-failure',width:390,assertions:languageRecovered?[]:['Failed language preference did not roll back and report its error'],crashed:false,blank:false,exceptions:[...exceptions],overflow:false});
    console.log(languageRecovered?'PASS mobile language preference rollback':'CHECK mobile language preference rollback');
    await check('mobile','/wallet/topup','payment-pending',390,undefined,true);
    const selectedPack = await cdp.evaluate("(() => { const pack=[...document.querySelectorAll('[role=radio]')].find((item)=>item.innerText.includes('Practice pack')); if(!pack) return false; pack.click(); return true; })()");
    const buyOpened = selectedPack && await cdp.evaluate("(() => { const button=[...document.querySelectorAll('[role=button],button')].find((item)=>item.innerText.trim().startsWith('Pay ')); if(!button) return false; button.click(); return true; })()");
    if (buyOpened) {
      await pause(300);
      await clickText("I've paid — check status");
    }
    await pause(300);
    const paymentState = await cdp.evaluate("(() => { const text=document.body.innerText; const status=[...document.querySelectorAll('[aria-live=polite]')].find((item)=>item.innerText.includes('Waiting for payment confirmation')); return { text, background: status ? getComputedStyle(status).backgroundColor : null }; })()");
    const pendingPaymentClear = buyOpened && paymentState.text.includes('Waiting for payment confirmation') && !paymentState.text.includes('Coins added') && paymentState.background !== 'rgb(236, 253, 245)';
    results.push({app:'mobile',path:'/wallet/topup',mode:'payment-pending-state',width:390,assertions:pendingPaymentClear?[]:['Pending payment was missing or styled as a successful payment'],crashed:false,blank:false,exceptions:[...exceptions],overflow:false});
    console.log(pendingPaymentClear?'PASS mobile pending-payment state':'CHECK mobile pending-payment state');
  }
  if (!process.env.AUDIT_ROUTES || process.env.AUDIT_ROUTES.split(',').includes('mobile:/home')) {
    await check('mobile','/home','broken');
    await check('mobile','/home','session-outage',390,undefined,true);
    const beforeSessionRetry = await cdp.evaluate("window.__auditCalls.filter((call)=>call.path==='/v1/me').length");
    await cdp.evaluate("window.__auditMode='session-recovered'");
    await clickText('Try again');
    await pause(900);
    const recoveredSession = await cdp.evaluate("({ text: document.body.innerText, path: location.pathname, meCalls: window.__auditCalls.filter((call)=>call.path==='/v1/me').length })");
    const sessionRecovered = recoveredSession.path === '/home' && recoveredSession.meCalls > beforeSessionRetry && !recoveredSession.text.includes('We couldn’t verify your saved sign-in.');
    results.push({app:'mobile',path:'/home',mode:'session-recovery',width:390,assertions:sessionRecovered?[]:['Saved session did not recover after the profile endpoint returned'],crashed:false,blank:false,exceptions:[...exceptions],overflow:false});
    console.log(sessionRecovered?'PASS mobile saved-session recovery':'CHECK mobile saved-session recovery');
  }
  await check('mobile','/support','outage');
  if (!process.env.AUDIT_ROUTES) {
    await check('mobile','/register','register-pref-outage',390,undefined,true);
    const formFilled = await cdp.evaluate(`(() => { const put=(label,value)=>{ const input=document.querySelector('input[aria-label="'+label+'"]'); if(!input) return false; const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; setter.call(input,value); input.dispatchEvent(new Event('input',{bubbles:true})); return true; }; return put('Full name','Study Student')&&put('Email','new-student@example.invalid')&&put('Password','valid-pass-123'); })()`);
    if(formFilled) await clickText('Create account');
    await pause(700);
    const registerState = await cdp.evaluate("({path:location.pathname,text:document.body.innerText,calls:window.__auditCalls})");
    const accountCreated = registerState.path === '/onboarding' &&
      registerState.calls.filter((call)=>call.path==='/v1/auth/register'&&call.method==='POST').length === 1 &&
      registerState.calls.filter((call)=>call.path==='/v1/me/preferences'&&call.method==='PATCH').length === 1 &&
      !registerState.text.includes('Fixture preference outage');
    results.push({app:'mobile',path:'/register',mode:'registration-preference-outage',width:390,assertions:formFilled&&accountCreated?[]:['Successful registration was reported as failed when its optional language update was offline'],crashed:false,blank:false,exceptions:[...exceptions],overflow:false});
    console.log(formFilled&&accountCreated?'PASS mobile registration with offline preference update':'CHECK mobile registration with offline preference update');
  }
  for(const viewport of viewports) for(const route of adminRoutes) await check('admin',route,route === '/login' ? 'guest' : 'admin',viewport.width,route==='/questions'?`admin-questions-${viewport.width}`:undefined,false,viewport.height);
  if (process.env.AUDIT_NAVIGATION === '1') {
    const navigation = await check('admin', '/', 'admin', 320, undefined, true, 740);
    if (navigation) {
      await cdp.evaluate(`document.querySelector('button[aria-label="Open menu"]').click()`);
      const search = async (value) => {
        await cdp.evaluate(`(() => {
          const field = document.querySelector('[role="dialog"] input[type="search"]');
          field.focus();
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, ${JSON.stringify(value)});
          field.dispatchEvent(new Event('input', { bubbles: true }));
        })()`);
        await pause(100);
      };
      await search('no matching page');
      const empty = await cdp.evaluate(`document.querySelector('[role="dialog"] nav [role="status"]')?.textContent.includes('No pages match')`);
      await cdp.call('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
      await cdp.call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
      const cleared = await cdp.evaluate(`document.querySelector('[role="dialog"] input[type="search"]')?.value === ''`);
      await search('announcements');
      const matched = await cdp.evaluate(`(() => {
        const links = document.querySelectorAll('[role="dialog"] nav a');
        if (links.length !== 1 || links[0].getAttribute('href') !== '/announcements') return false;
        links[0].click();
        return true;
      })()`);
      await pause(300);
      const moved = await cdp.evaluate(`location.pathname === '/announcements' && !document.querySelector('[role="dialog"]') && document.activeElement?.id === 'main-content'`);
      if (!empty || !cleared || !matched || !moved) navigation.assertions.push(`Navigation search failed: empty=${empty}, cleared=${cleared}, matched=${matched}, moved=${moved}`);
      navigation.exceptions = [...exceptions];
    }
  }
  if (process.env.AUDIT_ROUTES?.split(',').includes('admin:/proctoring')) {
    for (const width of [375, 1440]) {
      const live = await check('admin','/proctoring','admin-proctor-live',width);
      const before=await cdp.evaluate(`performance.getEntriesByType('resource').map((entry)=>entry.name)`);
      const opened=await cdp.evaluate(`(() => { const button=[...document.querySelectorAll('button')].find((item)=>item.title.includes('Audit Student')); button?.click(); return !!button; })()`);
      await pause(250);
      const watched=await cdp.evaluate(`(() => { const button=[...document.querySelectorAll('button')].find((item)=>item.textContent.includes('Watch & listen live')); button?.click(); return !!button; })()`);
      await pause(900);
      const after=await cdp.evaluate(`({resources:performance.getEntriesByType('resource').map((entry)=>entry.name),calls:window.__auditCalls,text:document.body.innerText,bodyOverflow:document.documentElement.scrollWidth>innerWidth+1,drawer:(() => { const drawer=document.querySelector('div.fixed.inset-0')?.firstElementChild; if (!drawer) return null; const edge=drawer.getBoundingClientRect().right; return {scrollWidth:drawer.scrollWidth,clientWidth:drawer.clientWidth,offenders:[...drawer.querySelectorAll('*')].filter((element)=>element.getBoundingClientRect().right>edge+1).sort((a,b)=>b.getBoundingClientRect().right-a.getBoundingClientRect().right).slice(0,5).map((element)=>({tag:element.tagName,className:typeof element.className==='string'?element.className.slice(0,120):'',text:element.textContent?.slice(0,60),right:element.getBoundingClientRect().right}))}; })()})`);
      live.perf.liveVideoLoadedBefore=before.some((url)=>url.includes('LiveProctorVideo'));
      live.perf.liveVideoLoadedAfter=after.resources.some((url)=>url.includes('LiveProctorVideo'));
      live.perf.liveStartRequests=after.calls.filter((call)=>call.path==='/v1/admin/proctor/sessions/audit-proctor-session/live').length;
      live.perf.drawerOverflow=after.drawer ? after.drawer.scrollWidth>after.drawer.clientWidth+1 : null;
      live.perf.drawerWidth=after.drawer;
      live.perf.bodyOverflow=after.bodyOverflow;
      if (!opened || !watched || live.perf.liveVideoLoadedBefore || !live.perf.liveVideoLoadedAfter || live.perf.liveStartRequests!==1 || !after.text.includes('Fixture stream unavailable')) live.assertions.push('Live viewer did not load on demand or show its connection error');
      if (live.perf.drawerOverflow || after.bodyOverflow) live.assertions.push('Live viewer overflowed the viewport');
      const capture=await cdp.call('Page.captureScreenshot',{format:'png'});
      writeFileSync(join(output,`admin-proctor-live-${width}.png`),Buffer.from(capture.data,'base64'));
    }
  }
  await check('admin','/users','admin-extreme',390);
  await check('admin','/users','admin-extreme',1440);
  await check('admin','/questions','admin-denied',390,'admin-permission-denied');
  await check('admin','/','admin-broken',390);
  await check('admin','/','guest',390,'admin-login');
  if (process.env.AUDIT_SETTINGS_INTERACTIONS === '1') {
    const settings = await check('admin','/settings','admin',390,'settings-mobile',true);
    await cdp.evaluate("location.hash='exam.integrity'");
    await pause(650);
    const deepLinkExpanded=await cdp.evaluate(`document.querySelector('[id="exam.integrity"] button[aria-expanded]')?.getAttribute('aria-expanded')==='true'`);
    settings.perf.expandedNodes=await cdp.evaluate(`document.querySelectorAll('*').length`);
    settings.perf.deepLinkTop=await cdp.evaluate(`document.getElementById('exam.integrity')?.getBoundingClientRect().top`);
    if (!deepLinkExpanded || settings.perf.deepLinkTop < 56) settings.assertions.push('Deep-linked setting did not open below the mobile header');
    const expandedCapture=await cdp.call('Page.captureScreenshot',{format:'png'});
    writeFileSync(join(output,'settings-deeplink-mobile.png'),Buffer.from(expandedCapture.data,'base64'));
    await clickText('Validate & preview', '[id="exam.integrity"]');
    await pause(300);
    const previewValid = await cdp.evaluate(`document.querySelector('[id="exam.integrity"]').innerText.includes('Valid configuration preview') && !window.__auditCalls.some(c=>c.method==='PUT'||c.path.endsWith('/restore'))`);
    await cdp.evaluate(`[...document.querySelectorAll('[id="exam.integrity"] button')].find((button)=>button.textContent.trim().startsWith('v'))?.click()`);
    await pause(500);
    await clickText('Review restore');
    const notRestoredYet = await cdp.evaluate(`!window.__auditCalls.some(c=>c.path.endsWith('/restore'))`);
    await clickText('Restore version 1');
    await pause(400);
    const restored = await cdp.evaluate(`window.__auditCalls.filter(c=>c.path.endsWith('/restore')&&c.method==='POST').length===1`);
    results.push({app:'admin',path:'/settings',mode:'preview-restore-interaction',assertions:previewValid&&notRestoredYet&&restored?[]:['Preview or restore review failed'],crashed:false,blank:false,exceptions:[...exceptions],overflow:false});
    const editedConfig = await cdp.evaluate(`(() => { const card=document.querySelector('[id="exam.integrity"]'); const input=card?.querySelector('input[type="number"]'); if(!input) return false; const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; setter.call(input,'22'); input.dispatchEvent(new Event('input',{bubbles:true})); return true; })()`);
    await clickText('Hide fields', '[id="exam.integrity"]');
    const fieldsUnmounted = await cdp.evaluate(`!document.querySelector('[id="exam.integrity"] input') && document.getElementById('exam.integrity').textContent.includes('Unsaved changes')`);
    await clickText('Show fields', '[id="exam.integrity"]');
    const draftPreserved = await cdp.evaluate(`document.querySelector('[id="exam.integrity"] input[type="number"]')?.value === '22'`);
    if (!fieldsUnmounted || !draftPreserved) settings.assertions.push('Collapsing the setting did not preserve the unsaved draft');
    await cdp.evaluate("window.__auditMode='config-conflict'");
    if(editedConfig) await clickText('Save','[id="exam.integrity"]');
    await pause(350);
    const conflictVisible = await cdp.evaluate(`document.querySelector('[id="exam.integrity"]')?.innerText.includes('changed since you opened it') && document.querySelector('[id="exam.integrity"]')?.innerText.includes('Reload current version')`);
    await cdp.evaluate("window.__auditMode='config-current'");
    if(conflictVisible) await clickText('Reload current version','[id="exam.integrity"]');
    await pause(350);
    const latestConfigLoaded = await cdp.evaluate(`({ value:document.querySelector('[id="exam.integrity"] input[type="number"]')?.value, conflict:document.querySelector('[id="exam.integrity"]')?.innerText.includes('changed since you opened it') })`);
    const staleConfigRecovered = editedConfig && conflictVisible && latestConfigLoaded.value === '25' && !latestConfigLoaded.conflict;
    results.push({app:'admin',path:'/settings',mode:'stale-config-recovery',assertions:staleConfigRecovered?[]:['Stale configuration was not reloaded after a version conflict'],crashed:false,blank:false,exceptions:[...exceptions],overflow:false});
    console.log(staleConfigRecovered?'PASS admin stale-configuration recovery':'CHECK admin stale-configuration recovery');
  }
  if (process.env.AUDIT_SEARCH_PERF === '1') {
    for (const width of [375, 1440]) {
      const search = await check('admin','/wallet','admin-wallet-search',width);
      if (search) {
        await cdp.evaluate(`[...document.querySelectorAll('button')].find((item)=>item.textContent.trim()==='Student wallets')?.click()`);
        await pause(150);
        const opened=await cdp.evaluate(`(() => { const input=document.querySelector('input[placeholder="Name or email"]'); input?.focus(); return !!input; })()`);
        if (!opened) search.assertions.push('Student wallet search input missing');
        else {
          for (const char of 'study-student') {
            await cdp.call('Input.insertText',{text:char});
            await pause(50);
          }
          await pause(800);
          search.perf.searchRequests=(await cdp.evaluate('window.__auditCalls')).filter((call)=>call.path==='/v1/admin/users').length;
          if (search.perf.searchRequests !== 1) search.assertions.push('Student wallet search made unexpected duplicate requests');
          const capture=await cdp.call('Page.captureScreenshot',{format:'png'});
          writeFileSync(join(output,`admin-wallet-search-${width}.png`),Buffer.from(capture.data,'base64'));
        }
      }
    }
  }
  if (process.env.AUDIT_PERF === '1') {
    const heavy = await check('mobile','/wallet','wallet-heavy',375,'wallet-heavy-top',true,812);
    if (heavy) {
      const samples=[];
      for (let i=0;i<5;i++) {
        const clicked=await cdp.evaluate(`(() => { const button=[...document.querySelectorAll('[role="button"]')].find((node)=>node.textContent.trim()==='Show more'); if(!button)return false; button.click(); return true; })()`);
        if (!clicked) break;
        await pause(350);
        samples.push(await cdp.evaluate(`({nodes:document.querySelectorAll('*').length,heap:performance.memory?.usedJSHeapSize??null,visibleTransactions:document.body.innerText.match(/History item \\d+/g)?.length??0})`));
      }
      heavy.perf.historyGrowth=samples;
      heavy.apiCalls=await cdp.evaluate('window.__auditCalls');
      const scrollSamples=[];
      for (let i=0;i<12;i++) {
        const sample=await cdp.evaluate(`(() => {
          const scrollables=[...document.querySelectorAll('*')].filter((element)=>element.scrollHeight>element.clientHeight+100);
          const target=scrollables.sort((a,b)=>(b.scrollHeight-b.clientHeight)-(a.scrollHeight-a.clientHeight))[0];
          if (!target) return { found:false };
          target.scrollTop=target.scrollHeight;
          return { found:true, scrollHeight:target.scrollHeight, clientHeight:target.clientHeight };
        })()`);
        await pause(250);
        scrollSamples.push({...sample,...await cdp.evaluate(`({visibleLast:document.body.innerText.includes('History item 299'),nodes:document.querySelectorAll('*').length})`)});
        if (scrollSamples.at(-1).visibleLast) break;
      }
      heavy.perf.historyEnd={...scrollSamples.at(-1),scrollSteps:scrollSamples.length};
      const bottom=await cdp.call('Page.captureScreenshot',{format:'png'});
      writeFileSync(join(output,'wallet-heavy-bottom.png'),Buffer.from(bottom.data,'base64'));
      if (heavy.apiCalls.filter((call)=>call.path==='/v1/wallet/transactions').length !== 6 || !heavy.perf.historyEnd.visibleLast) heavy.assertions.push('Loaded history was not reachable with six transaction requests');
      writeFileSync(join(output,'results.json'),JSON.stringify({generatedAt:new Date().toISOString(),fixtureOnly:true,complete:false,results},null,2));
    }
  }
  if (process.env.AUDIT_WALLET_FILTER === '1') {
    const filtered = await check('mobile', '/wallet', 'wallet-filtered', 375, undefined, true);
    if (filtered) {
      await clickText('Spent');
      const noMatchCopy = await cdp.evaluate(`document.body.innerText.includes('No matches in the history loaded so far.')`);
      await clickText('Show more');
      await pause(450);
      const state = await cdp.evaluate(`({ found:document.body.innerText.includes('History item 50'), calls: window.__auditCalls.filter((call)=>call.path === '/v1/wallet/transactions').length })`);
      if (!noMatchCopy || !state.found || state.calls !== 2) filtered.assertions.push('The spent filter failed to find a match on an older page');
      filtered.exceptions = [...exceptions];
    }
  }
  if (process.env.AUDIT_STAKE_DUELS === '1' || process.env.AUDIT_EVENTS === '1') {
    const clickButton = (label, startsWith = false) =>
      cdp.evaluate(`(() => {
        const button = [...document.querySelectorAll('button,[role="button"]')].find((element) => {
          const name = element.getAttribute('aria-label') ?? element.innerText.trim();
          return ${startsWith ? `name.includes(${JSON.stringify(label)})` : `name === ${JSON.stringify(label)} || element.innerText.trim().endsWith(${JSON.stringify(label)})`};
        });
        if (!button) return false;
        button.scrollIntoView({block:'center'});
        button.click();
        return true;
      })()`);
    for (const width of [375, 1440]) {
      const arrival = await check('mobile', '/home', 'coin-duels-any', width);
      if (arrival) {
        await clickButton('Stake Duels', true);
        await pause(800);
        const deepLink = await cdp.evaluate(`location.pathname === '/arena' && new URLSearchParams(location.search).get('tab') === 'stake_duel'`);
        if (!deepLink) arrival.assertions.push('Home did not open Stake Duels directly');
      }
      for (const [mode, label, disabled] of [
        ['coin-duels-earned', 'Earned coins available: 100', true],
        ['coin-duels-any', 'Coins available: 600', false],
        ['coin-duels-minor', 'Earned coins available: 100', true],
      ]) {
        const duels = await check('mobile', '/arena', mode, width, mode === 'coin-duels-any' ? `stake-duels-${width}` : undefined);
        if (!duels) continue;
        for (let attempt = 0; attempt < 12; attempt++) {
          if (await cdp.evaluate(`document.body.innerText.includes('Practice matchup')`)) break;
          await pause(250);
        }
        await clickButton('1vs1');
        await pause(350);
        const initial = await cdp.evaluate(`(() => {
          const active = [...document.querySelectorAll('[role="tab"]')].find((tab) => (tab.getAttribute('aria-label') ?? tab.textContent).trim() === 'Stake Duel');
          const join = [...document.querySelectorAll('button,[role="button"]')].find((button) => button.textContent.includes('Register ·'));
          return { hasSeatPicker:document.body.innerText.includes('Choose a team seat'), selected: active?.getAttribute('aria-selected') === 'true' || Boolean(document.querySelector('[data-stake-cosmic-active="true"]')), hasLabel: document.body.innerText.includes(${JSON.stringify(label)}), disabled: Boolean(join?.disabled || join?.getAttribute('aria-disabled') === 'true'), hasJoin: !!join };
        })()`);
        duels.stakeInitial = initial;
        if (initial.hasSeatPicker || !initial.selected || !initial.hasLabel || !initial.hasJoin || initial.disabled !== disabled) {
          duels.assertions.push('Stake Duels did not open with the correct balance and entry availability');
        }
        if (mode !== 'coin-duels-any' || !initial.hasJoin) continue;
        await clickButton('Register ·', true);
        await pause(250);
        const confirms = await cdp.evaluate(`document.body.innerText.includes('120 coins will be held') && !window.__auditCalls.some(c => c.method === 'POST' && c.path.endsWith('/join'))`);
        await clickButton('Cancel');
        await pause(250);
        if (!confirms) duels.assertions.push('Quick Join did not confirm the coin cost before submitting');
        await clickButton('4vs4');
        await pause(300);
        const noMatches = await cdp.evaluate(`document.body.innerText.includes('No rooms match these filters.')`);
        if (!noMatches) duels.assertions.push('Team-size filter did not show its empty state');
        await clickButton('2vs2');
        await pause(300);
        await clickButton('Choose a team seat');
        await pause(400);
        await clickButton('Comets, seat 1');
        const roomDetails = await cdp.evaluate(`document.body.innerText.includes('Join Seat · 120 coins') && document.body.innerText.includes('Comets') && document.body.innerText.includes('Falcons')`);
        if (!roomDetails) duels.assertions.push('Room picker did not expose the selected seat and entry cost');
        const capture = await cdp.call('Page.captureScreenshot', { format: 'png' });
        writeFileSync(join(output, `stake-room-${width}.png`), Buffer.from(capture.data, 'base64'));
        await clickButton('Join Seat · 120 coins');
        await pause(300);
        const booked = await cdp.evaluate(`window.__auditCalls.some((call) => call.method === 'POST' && call.path.endsWith('/rooms/fixture-stake-room/join'))`);
        if (!booked) duels.assertions.push('Confirming a team seat did not submit a room registration');
        duels.stakeRoomRequests = await cdp.evaluate(`window.__auditCalls.filter(c => c.path.startsWith('/v1/compete/taxonomy')).length`);
      }
    }
    for (const width of [375, 1440]) {
      const admin = await check('admin', '/duels', 'admin-stake-duels', width);
      if (!admin) continue;
      let opened = false;
      for (let attempt = 0; attempt < 12 && !opened; attempt++) {
        opened = await clickButton('Edit');
        if (!opened) await pause(250);
      }
      await pause(500);
      const controls = await cdp.evaluate(`(() => {
        const dialog = document.querySelector('[role="dialog"]');
        const legend = [...(dialog?.querySelectorAll('legend') ?? [])].find((item) => item.innerText === 'Team rules');
        legend?.scrollIntoView({block:'start'});
        const bot = [...(dialog?.querySelectorAll('[role="switch"]') ?? [])].find((item) => item.parentElement.innerText.includes('Allow bot substitutes'));
        return Boolean(dialog && dialog.innerText.includes('Empty seats allowed per team') && dialog.innerText.includes('Entry and play terms') &&
          bot?.getAttribute('aria-checked') === 'false' && dialog.scrollWidth <= dialog.clientWidth + 1);
      })()`);
      if (!controls) admin.assertions.push('Admin could not see the team and economy controls with bots off by default');
      const capture = await cdp.call('Page.captureScreenshot', { format:'png' });
      writeFileSync(join(output, `stake-admin-rules-${width}.png`), Buffer.from(capture.data, 'base64'));
      await cdp.evaluate(`(() => {
        const dialog = document.querySelector('[role="dialog"]');
        dialog?.querySelector('button[aria-label="Close"]')?.click();
      })()`);
      const rooms = await clickButton('Rooms (1)', true);
      if (rooms) {
        await pause(200);
        await clickButton('Change start', true);
        const schedule = await cdp.evaluate(`Boolean(document.querySelector('[role="dialog"] input[type="datetime-local"]'))`);
        if (!schedule) admin.assertions.push('Admin could not open the room-specific reschedule form');
        else {
          await clickButton('Save start time');
          await pause(250);
          const saved = await cdp.evaluate(`window.__auditCalls.some((call) => call.method === 'PATCH' && call.path.endsWith('/rooms/team-room/schedule'))`);
          if (!saved) admin.assertions.push('Saving the room start did not submit the room-specific schedule request');
        }
      } else admin.assertions.push('Admin could not open the room list');
      admin.exceptions = [...exceptions];
    }
    for (const width of [375, 1440]) {
      const solo = await check('mobile', '/arena', 'coin-duels-register', width);
      if (!solo) continue;
      await clickButton('1vs1');
      await pause(400);
      await clickButton('Register ·', true);
      await pause(250);
      await clickButton('Confirm entry');
      await pause(250);
      const booked = await cdp.evaluate(`window.__auditCalls.some((call) => call.method === 'POST' && call.path.endsWith('/offers/fixture-duel/join'))`);
      if (!booked) solo.assertions.push('Confirming a 1v1 entry did not register directly');
    }
    const short = await check('mobile', '/arena', 'coin-duels-short', 375, 'stake-duel-short-handed');
    if (short) {
      const notices = await cdp.evaluate(`document.body.innerText.includes('Comets have open seats') && document.body.innerText.includes('360 coins') && document.body.innerText.includes('Leaving now cancels the room')`);
      if (!notices) short.assertions.push('The booked room did not explain its short-handed payout and withdrawal consequence');
    }
    await check('mobile', '/arena', 'coin-duels-hindi', 375, 'stake-duels-hindi');
  }
  if (process.env.AUDIT_TOURNAMENT_ROOMS === '1') {
    for (const width of [320, 1440]) {
      const room = await check('mobile', '/tournament/fixture', 'tournament-room-audit', width);
      if (!room) continue;
      await clickText('Read more');
      const expanded = await cdp.evaluate(`[...document.querySelectorAll('[aria-expanded="true"]')].some((item) => item.innerText === 'Read less')`);
      if (!expanded) room.assertions.push('The rules expander did not announce its expanded state');
      const selected = await cdp.evaluate(`(() => {
        const seat = [...document.querySelectorAll('button,[role="button"]')].find((item) => item.innerText.includes('#1') && item.innerText.match(/open|available/i));
        if (!seat) return false;
        seat.scrollIntoView({block:'center'});
        seat.click();
        return true;
      })()`);
      if (!selected) room.assertions.push('An open tournament seat could not be selected');
      else {
        await pause(200);
        const pressed = await cdp.evaluate(`Boolean(document.querySelector('[aria-pressed="true"]')?.textContent.includes('Selected')) || [...document.querySelectorAll('[aria-pressed="true"]')].some((item) => item.innerText.includes('Selected'))`);
        if (!pressed) room.assertions.push('The selected tournament seat did not announce its state');
        if (width === 320) {
          await cdp.evaluate('window.__auditTakeSeat = true');
          for (let attempt = 0; attempt < 60; attempt++) {
            if (await cdp.evaluate(`document.body.innerText.includes('This seat is no longer available')`)) break;
            await pause(300);
          }
          const recovered = await cdp.evaluate(`(() => {
            const register = [...document.querySelectorAll('[role="button"]')].find((item) => item.innerText.includes('Register ·'));
            return document.body.innerText.includes('This seat is no longer available') && register?.getAttribute('aria-disabled') === 'true';
          })()`);
          if (!recovered) room.assertions.push('A seat taken by another player remained available to submit');
        }
        const capture = await cdp.call('Page.captureScreenshot', { format:'png' });
        writeFileSync(join(output, `tournament-seat-audit-${width}.png`), Buffer.from(capture.data, 'base64'));
        if (width === 320) {
          await clickText('Clear selection');
          const cleared = await cdp.evaluate(`(() => {
            const register = [...document.querySelectorAll('[role="button"]')].find((item) => item.innerText.includes('Register ·'));
            return Boolean(register && register.getAttribute('aria-disabled') !== 'true') &&
              !document.body.innerText.includes('This seat is no longer available');
          })()`);
          if (!cleared) room.assertions.push('Clearing the stale seat did not restore registration');
        }
      }
      room.exceptions = [...exceptions];
    }
  }
  if (process.env.AUDIT_EVENTS === '1') {
    for (const width of [375, 1440]) {
      const live = await check('mobile', '/home', 'event-ads-live', width, `event-ad-${width}`);
      if (live) {
        const initial = await cdp.evaluate(`(() => {
          const ad = document.querySelector('[data-testid="home-event-ads"]');
          const resume = [...document.querySelectorAll('[role="button"]')].find((el) => el.innerText.includes('Sample exam series'));
          return { shown:ad?.innerText.includes('Winter Olympiad'), beforeResume:!!(ad && resume && (ad.compareDocumentPosition(resume) & Node.DOCUMENT_POSITION_FOLLOWING)), regular:!!document.querySelector('[data-testid="home-banners"]') };
        })()`);
        await pause(5100);
        const expired = await cdp.evaluate(`!document.querySelector('[data-testid="home-event-ads"]') && document.body.innerText.includes('Sample exam series')`);
        if (!initial.shown || !initial.beforeResume || initial.regular || !expired) live.assertions.push('Event ad placement or expiry failed');
      }
      const hidden = await check('mobile', '/home', 'event-ads-hidden', width);
      if (hidden && await cdp.evaluate(`!!document.querySelector('[data-testid="home-event-ads"]')`)) hidden.assertions.push('Empty ad slot was rendered');
      const cms = await check('admin', '/cms', 'admin-event-ads', width);
      if (cms) {
        await clickText('Event ad');
        const draft = await cdp.evaluate(`(() => {
          const form = document.querySelector('[role="dialog"]');
          return form?.innerText.includes('New event ad') && form.querySelector('[role="switch"]')?.getAttribute('aria-checked') === 'false' && form.querySelectorAll('input[type="datetime-local"]').length === 2;
        })()`);
        if (!draft) cms.assertions.push('Event ad form did not default to hidden with schedule controls');
        const capture = await cdp.call('Page.captureScreenshot', { format: 'png' });
        writeFileSync(join(output, `admin-event-ad-${width}.png`), Buffer.from(capture.data, 'base64'));
      }
    }
  }
  if (process.env.AUDIT_MOTION === '1') {
    await cdp.call('Emulation.setCPUThrottlingRate', { rate: 4 });
    for (const preference of ['no-preference', 'reduce']) {
      await cdp.call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: preference }] });
      for (const width of [375, 1440]) {
        const exam = await check('mobile', '/exam/fixture', 'motion-exam', width, undefined, true);
        if (exam) {
          await pause(300);
          const selected = await cdp.evaluate(`(() => { const first=document.querySelector('[role="radio"]'); first?.click(); return !!first; })()`);
          await pause(100);
          const checked = await cdp.evaluate(`document.querySelector('[role="radio"]')?.getAttribute('aria-checked')==='true'`);
          const next = await cdp.evaluate(`(() => { const button=document.querySelector('[aria-label="Save & next"]'); button?.click(); return !!button; })()`);
          await pause(250);
          const advanced = await cdp.evaluate(`document.body.innerText.includes('Audit question 2') && !document.body.innerText.includes('Audit question 1')`);
          await cdp.evaluate(`document.querySelector('[aria-label="Question 1"]')?.click()`);
          await pause(250);
          const restored = await cdp.evaluate(`document.body.innerText.includes('Audit question 1') && document.querySelector('[role="radio"]')?.getAttribute('aria-checked')==='true'`);
          exam.mode = `motion-exam-${preference}`;
          exam.exceptions = [...exceptions];
          exam.perf.exam = { selected, checked, next, advanced, restored };
          if (!selected || !checked || !next || !advanced || !restored) exam.assertions.push('Exam answer or navigation failed during the question transition');
        }
        const banners = await check('mobile', '/home', 'motion-banners', width, undefined, true);
        if (!banners) continue;
        const selector = '[data-testid="home-banners"]';
        for (let i = 0; i < 10; i++) {
          if (await cdp.evaluate(`!!document.querySelector('${selector}')`)) break;
          await pause(300);
        }
        await cdp.evaluate(`document.querySelector('${selector}')?.scrollIntoView({ block: 'center' })`);
        await pause(350);
        const read = `(() => {
          const region = document.querySelector('${selector}');
          const scroller = region && [...region.querySelectorAll('*')].find((node) => node.scrollWidth > node.clientWidth + 10 && /auto|scroll/.test(getComputedStyle(node).overflowX));
          return {
            offset: scroller?.scrollLeft,
            selected: region?.querySelector('[aria-pressed="true"]')?.getAttribute('aria-label'),
            playback: region?.querySelector('[aria-label$="banner rotation"]')?.getAttribute('aria-label'),
            visibleCount: /\\b1 of 3\\b/.test(region?.innerText ?? '')
          };
        })()`;
        const normal = preference === 'no-preference';
        const initial = await cdp.evaluate(read);
        await pause(6500);
        const idle = await cdp.evaluate(read);
        if (normal) {
          await cdp.evaluate(`document.querySelector('[aria-label="Pause banner rotation"]')?.click()`);
          await pause(100);
        }
        await cdp.evaluate(`document.querySelector('[aria-label="Show Review your results"]')?.click()`);
        await pause(650);
        const picked = await cdp.evaluate(read);
        const capture = await cdp.call('Page.captureScreenshot', { format: 'png' });
        writeFileSync(join(output, `home-banners-${width}-${preference}.png`), Buffer.from(capture.data, 'base64'));
        await cdp.evaluate(`document.querySelector('[data-testid="home-banner-track"]')?.scrollBy({ left: -${(picked.offset ?? 0) * 0.4}, behavior: 'instant' })`);
        await pause(450);
        const scrolled = await cdp.evaluate(read);
        let resumed, persisted;
        if (normal && width === 375) {
          await cdp.call('Page.reload');
          for (let attempt = 0; attempt < 30; attempt++) {
            if ((await cdp.evaluate(read)).playback === 'Play banner rotation') break;
            await pause(300);
          }
          await cdp.evaluate(`document.querySelector('${selector}')?.scrollIntoView({ block: 'center' })`);
          await pause(300);
          persisted = await cdp.evaluate(read);
          if (persisted.playback === 'Play banner rotation') {
            await cdp.evaluate(`document.querySelector('[aria-label="Play banner rotation"]')?.click()`);
            await pause(6600);
            resumed = await cdp.evaluate(read);
          }
        }
        if (normal) await cdp.evaluate("localStorage.removeItem('home_banner_playback')");
        banners.mode = `motion-banners-${preference}`;
        banners.perf.carousel = { initial, idle, picked, scrolled, persisted, resumed, cpuThrottle: 4 };
        const advanced = idle.selected === 'Show Tournament season' && idle.offset > initial.offset;
        const steady = idle.selected === initial.selected && idle.offset === initial.offset;
        if (initial.selected !== 'Show Practice round' || initial.visibleCount || (normal ? !advanced : !steady)
          || picked.selected !== 'Show Review your results' || !(picked.offset > idle.offset)
          || scrolled.selected !== 'Show Tournament season' || !(scrolled.offset < picked.offset)
          || (normal && picked.playback !== 'Play banner rotation')
          || (normal && width === 375 && (persisted?.playback !== 'Play banner rotation' || resumed?.selected !== 'Show Tournament season'))) {
          banners.assertions.push('Banner autoplay, pause persistence, reduced motion, or dot navigation failed');
        }
        banners.exceptions = [...exceptions];
      }
    }
  }
  complete = true;
  await browser.call('Browser.close'); browser.ws.close();
} finally {
  results.splice(0, results.length, ...new Map(results.map(result => [identity(result), result])).values());
  writeFileSync(join(output,'results.json'),JSON.stringify({generatedAt:new Date().toISOString(),fixtureOnly:true,scope:process.env.AUDIT_ROUTES ?? 'all',complete,results},null,2));
  cdp?.ws.close(); chrome?.kill(); mobileServer?.close();adminServer?.close();
}
const failed=results.filter((r)=>r.crashed||r.blank||r.exceptions.length||r.overflow||r.assertions.length);
console.log(JSON.stringify({screens:results.length,needsReview:failed.length}));
if(failed.length) process.exitCode=1;
