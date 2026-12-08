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
const output = resolve(root, process.env.AUDIT_OUTPUT ?? 'docs/pet/browser');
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
   else if(path === '/v1/pet/me') body = {preferences:{hidden:false,paused:false,reducedMotion:false,muted:true,promotionsDisabled:false},history:{}};
   else if(path === '/v1/pet/context') {
     if (window.__auditMode === 'context-outage') { status = 503; body = {message:'Fixture context unavailable'}; }
     else body = {
       generatedAt: new Date().toISOString(),
       user: { id:'audit-student', firstName:'Study', displayName:'Study Student', language: mode==='hi'?'HI':'EN', audience:'EXAM', classLevel:null, examNames:[{en:'SSC CGL',hi:'एसएससी सीजीएल'}], xp:165, level:2, xpForNextLevel:200, xpIntoLevel:65, streakDays:3, dailyGoalQuestions:25, answeredToday:12, goalCompletedToday:false, accountAgeDays:10, isMinor:false, minorTopUpAllowed:true, minorPaidEntryAllowed:true },
       learning: { testsCompleted:2, averageAccuracy:76, lastScorePercent:78, bestScorePercent:82, isLatestPersonalBest:false, daysSinceLastActivity:0, unfinishedAttempt:null, enrolledSeries:null, weakSubject:{id:'s1',nameEn:'Quant',nameHi:'गणित',accuracy:62,correct:12,attempted:20}, mistakesCount:4 },
       competitions: { liveCount:1, upcomingCount:1, upcomingRegistered:[], featuredContests:[{slug:'winter-olympiad',titleEn:'Winter Olympiad',titleHi:'शीतकालीन ओलंपियाड',status:'REG_OPEN',format:'MASS',entryMode:'PAID',entryCoins:50,prizePoolCoins:2000,topRewardEn:'Medal',topRewardHi:null,startsAt:new Date(Date.now()+7200000).toISOString(),minutesUntilStart:120,questionCount:30,durationMinutes:45,seatsLeft:12,rulesSummaryEn:'+4 / -1',rulesSummaryHi:'+4 / -1',registered:false}] },
       duels: { enabled:true, paidEnabled:true, rating:1240, tierName:'Bronze', tierNameHi:'कांस्य', wins:1, streak:1, cheapestPaidOffer:null },
       promotions: { ads:[] },
       notifications: { unreadCount:0, recentUnread:[] },
       support: { ticketsEnabled:true, contactEmail:'help@testwise.example', hoursEn:'9-6 IST', hoursHi:'9-6 IST', openTicketsCount:0, latestTicket:null, faqs:[] },
       wallet: { enabled:true, coinBalanceSummaryVisible:true, availableCoins:40, earnedCoins:40, purchasedCoins:0, topUpEnabled:true, redemptionsEnabled:true, upiPayoutsEnabled:false, coinValuePaise:10, cheapestPack:{id:'p1',titleEn:'Starter Pack',titleHi:'शुरुआती पैक',coins:500,bonusCoins:50,pricePaise:5000} },
       referral: { enabled:true, code:'TWSTUDY99', totalFriends:0, totalCoinsEarned:0, signupBonusCoins:50, referrerSignupBonusCoins:25, tierAPercent:3, tierBPercent:2, tierCPercent:1, pendingFriends:0, qualifiedFriends:0, minWithdrawalForCommissionPaise:25000, automaticCoinGrantsEnabled:true, shareUrl:'/join?code=TWSTUDY99', termsSummaryEn:'Share code TWSTUDY99 under current active referral terms.', termsSummaryHi:'सक्रिय रेफ़रल शर्तों के तहत कोड TWSTUDY99 साझा करें।' },
       commerce: { paidOrdersCount:0, topupOrdersCount:0, lastOrder:null, pendingOrFailedOrder:null, ownedSeriesIds:[], recommendedSeries:[{id:'sr1',slug:'ssc-pro',titleEn:'SSC CGL Complete Series',titleHi:'एसएससी संपूर्ण सीरीज़',pricePaise:9900,mrpPaise:19900,priceCoins:990,mrpCoins:1990,freeTestCount:2,totalTests:20,examNameEn:'SSC CGL',examNameHi:'एसएससी सीजीएल'}], packs:[{id:'p1',titleEn:'Starter Pack',titleHi:'शुरुआती पैक',coins:500,bonusCoins:50,pricePaise:5000,badgeEn:null,badgeHi:null,coinsPerRupee:11}] },
       dailyRewards: { enabled:true, streakCount:3, dailyClaimable:true, nextDailyCoins:20, claimableMissionsCount:0 },
       rewardedAds: { available:false, provider:null, dailyRemaining:0, dailyCap:0, cooldownRemainingSeconds:0, rewardCoins:0 },
       promotionAuth: { authorized:false, reason:'promotion_kill_switch', sessionCap:1, dailyCap:2, usedToday:0, minIntervalSeconds:90, cohort:'treatment', experiment:'companion-v1', campaigns:[] }
     };
   }
   else if(path.startsWith('/v1/pet/')) body = {ok:true};
   else if(path === '/v1/admin/pet/analytics') body = {since:new Date().toISOString(),events:[{event:'greeting',experiment:'companion-v1',_count:{_all:12}}],tutorials:[{tutorialId:'home.welcome',status:'acknowledged',_count:{_all:9}}],summary:{activeUsersExposed:12,optOutUsers:0,optOutRatePct:0,tutorialCompletionRatePct:75,shortfallsDetected:2,assetFailures:0,referralCoinCostPaise:2500},experiments:[{experiment:'companion-v1',usersExposed:12,interactions:18,clicks:6,dismissals:1,paidOrdersCount:3,grossRevenuePaise:25000,refundedPaise:0,gatewayFeesPaise:500,netContributionPaise:24500}],campaigns:[]};
   else if(path === '/v1/admin/pet/simulate') body = {route:'/home',scenario:'active_free',promotionsEnabled:false,segments:['active_free_learner','exam_specific'],matchedCampaigns:[],suppressedCampaigns:[{id:'demo',name:'Demo',reason:'promotion_kill_switch'}],matchingTutorials:[{id:'home.welcome',trigger:'visit',completion:'acknowledge',anchor:'home.daily_progress'}],finalDecision:'SILENCE'};
   else if(path.endsWith('/pet.published/history')) body = [];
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
   else if(path === '/v1/duels/paid' && mode.startsWith('coin-duels-')) body = [{ id:'fixture-duel', titleEn:'Practice matchup', titleHi:null, entryCoins:120, prizeCoins:200, questionCount:3, secondsPerQuestion:8, examName:null, openRooms:2, waitingRooms:0, eligible:true, myRoom:null }];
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

let chrome, mobileServer, adminServer, cdp;
const evidence={fixture:true,states:[],checks:[],errors:[],console:[],recording:[]};
try {
 mobileServer=process.env.PET_DEV_PORT?{address:()=>({port:Number(process.env.PET_DEV_PORT)}),close(){}}:await staticServer(process.env.PET_WEB_DIR??'/tmp/testwise-pet-web');
 adminServer=await staticServer('/tmp/testwise-audit-admin');
 const profile=mkdtempSync(join(tmpdir(),'pet-browser-'));
 chrome=spawn('google-chrome',['--headless=new','--no-sandbox','--disable-dev-shm-usage','--disable-gpu','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1','--remote-debugging-port=0',`--user-data-dir=${profile}`,'about:blank'],{stdio:['ignore','ignore','pipe']});
 let browserURL;await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('Chrome startup timeout')),20000);chrome.stderr.on('data',raw=>{const match=String(raw).match(/DevTools listening on (ws:\/\/[^\s]+)/);if(match){browserURL=match[1];clearTimeout(timer);resolve();}});chrome.once('error',reject);});
 const browser=new CDP(browserURL);const target=await browser.call('Target.createTarget',{url:'about:blank'});const targets=await(await fetch(new URL('/json/list',browserURL.replace('ws:','http:')))).json();cdp=new CDP(targets.find(t=>t.id===target.targetId).webSocketDebuggerUrl);
 cdp.on('Runtime.consoleAPICalled',r=>{if(r.type==='error'||r.type==='warning')evidence.console.push({type:r.type,args:r.args.map(a=>a.value??a.description),stack:r.stackTrace});});
 if(process.env.PET_RECORD){
  mkdirSync(join(output,'frames'),{recursive:true});
  cdp.on('Page.screencastFrame',async frame=>{
   const name=String(evidence.recording.length).padStart(5,'0')+'.jpg';
   writeFileSync(join(output,'frames',name),Buffer.from(frame.data,'base64'));
   evidence.recording.push({file:name,timestamp:frame.metadata.timestamp});
   await cdp.call('Page.screencastFrameAck',{sessionId:frame.sessionId});
  });
 }
 await cdp.call('Page.enable');await cdp.call('Runtime.enable');await cdp.call('Network.enable');
 cdp.on('Runtime.exceptionThrown',r=>evidence.errors.push(r.exceptionDetails.exception?.description??r.exceptionDetails.text));
 await cdp.call('Page.addScriptToEvaluateOnNewDocument',{source:source+`;localStorage.removeItem('pet_greeting_audit-student');localStorage.removeItem('pet_audit-student');window.__petTrace=[];new MutationObserver(()=>{const n=document.querySelector('[data-testid^="pet-state-"]');const state=n?.getAttribute('data-testid');if(state&&window.__petTrace.at(-1)?.state!==state)window.__petTrace.push({state,time:performance.now()});}).observe(document,{subtree:true,attributes:true,childList:true});`});
 const click=async text=>{const found=await cdp.evaluate(`(()=>{const n=[...document.querySelectorAll('[role="button"],[role="tab"],button')].find(n=>n.textContent.trim().includes(${JSON.stringify(text)})||n.getAttribute('aria-label')===${JSON.stringify(text)});if(!n)return false;n.click();return true;})()`);if(!found)throw new Error('Missing button: '+text);};
 const shot=async name=>{const s=await cdp.call('Page.captureScreenshot',{format:'png'});writeFileSync(join(output,name+'.png'),Buffer.from(s.data,'base64'));};
 for(const width of (process.env.PET_WIDTHS ?? '320,393,768,1115,1440').split(',').map(Number)){
  await cdp.call('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:false});await cdp.call('Page.navigate',{url:`http://127.0.0.1:${mobileServer.address().port}/home`});
  if(process.env.PET_RECORD && width === 393) await cdp.call('Page.startScreencast',{format:'jpeg',quality:75,everyNthFrame:2});
  await pause(process.env.PET_DEV_PORT?20000:1800);await shot(`greeting-${width}`);await pause(3400);
  evidence.states.push({width,trace:await cdp.evaluate('window.__petTrace')});
  const blankImgs = await cdp.evaluate(`[...document.querySelectorAll('[data-testid^="pet-state-"] img')].filter(img => parseFloat(getComputedStyle(img).opacity) > 0.1 && (!img.complete || img.naturalWidth === 0)).length`);
  evidence.checks.push({width,performance:await cdp.evaluate('window.__auditPerf'),resources:await cdp.evaluate('performance.getEntriesByType("resource").filter(r=>r.name.includes(".webp")).length'),blankVisibleSprites:blankImgs});
  await click('Show me around');await pause(3500);await shot(`tutorial-${width}`);
  const a11y = await cdp.evaluate(`(()=>{const btn=document.querySelector('[data-testid^="pet-state-"] [role="button"]');const speech=document.querySelector('[data-testid="pet-speech"]');const btns=[...(speech?.querySelectorAll('[role="button"]')??[])];const smallBtns=btns.filter(b=>b.getBoundingClientRect().height < 42).map(b=>({txt:b.textContent?.trim(),h:Math.round(b.getBoundingClientRect().height)}));return {expanded:btn?.getAttribute('aria-expanded'),spotlight:!!document.querySelector('[data-testid="pet-spotlight"]'),smallBtns};})()`);
  evidence.checks.push({width, ...a11y});
  await click('Dismiss');await pause(2000);await click('Ask your companion');await pause(600);await shot(`menu-${width}`);
  await cdp.evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
  await pause(350);
  const escClosed = await cdp.evaluate(`!document.querySelector('[data-testid="pet-speech"]')`);
  await click('Ask your companion');await pause(400);
  await click('Guide & companion controls');
  await click('Hide companion');await pause(2800);
  if(process.env.PET_RECORD && width === 393) await cdp.call('Page.stopScreencast');
  evidence.checks.push({width,escClosed,hidden:await cdp.evaluate(`!!document.querySelector('[data-testid="pet-recall"]')`),instances:await cdp.evaluate(`document.querySelectorAll('[data-testid="pet-overlay"]').length`)});
 }
 // Verify Hindi localization & dark Arena theme rendering cleanly
 await cdp.call('Emulation.setDeviceMetricsOverride',{width:393,height:852,deviceScaleFactor:1,mobile:false});
 await cdp.call('Page.navigate',{url:`http://127.0.0.1:${mobileServer.address().port}/home?audit=hi`});await pause(4500);
 await click('साथी से मदद लें');await pause(600);await shot('hindi-menu-393');
 await cdp.call('Page.navigate',{url:`http://127.0.0.1:${mobileServer.address().port}/arena`});await pause(2600);
 await click('Ask your companion');await pause(600);await shot('arena-dark-393');
 await cdp.call('Page.navigate',{url:`http://127.0.0.1:${mobileServer.address().port}/exam/check`});await pause(1600);evidence.checks.push({protectedRoute:true,overlayCount:await cdp.evaluate(`document.querySelectorAll('[data-testid="pet-overlay"]').length`)});
 await cdp.call('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
 await cdp.call('Page.navigate',{url:`http://127.0.0.1:${adminServer.address().port}/pet-studio?audit=admin`});await pause(1800);await shot('studio-overview');
 await click('Campaigns');await pause(400);await shot('studio-campaigns');
 await click('Psychology & ML');await pause(400);await click('Run Simulation');await pause(600);await shot('studio-simulator');
 await click('Overview');await pause(500);
 for(const name of Object.keys(JSON.parse(readFileSync(join(root,'apps/mobile/assets/pet/manifest.json'),'utf8')).animations)){
  await cdp.evaluate(`(()=>{const select=[...document.querySelectorAll('select')].find(s=>[...s.options].some(o=>o.value==='Greetings'));select.value=${JSON.stringify(name)};select.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  const frames=[];for(let i=0;i<(name==='Idle_and_Blinking'?42:18);i++){frames.push(await cdp.evaluate(`document.querySelector('img')?.getAttribute('src')`));await pause(140);}
  evidence.checks.push({animation:name,distinctFrames:new Set(frames).size});await shot('animation-'+name);
 }
 evidence.requests=await cdp.evaluate('window.__auditCalls');
 writeFileSync(join(output,'evidence.json'),JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence,null,2));
} finally {writeFileSync(join(output,'evidence.json'),JSON.stringify(evidence,null,2));cdp?.ws.close();chrome?.kill();mobileServer?.close();adminServer?.close();}
