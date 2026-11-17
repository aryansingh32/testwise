import { type GenQ, type Spec, expand, fmt, gcd, lcm, clean, near, numOpts, stringOpts } from './core';

const S = 'quantitative-aptitude';
const EX = ['ssc-cgl', 'banking', 'railway', 'ssc-chsl'] as const;
const T = {
  pct: ['percentages', 'Percentages', 'प्रतिशत'],
  pl: ['profit-loss', 'Profit and Loss', 'लाभ और हानि'],
  si: ['interest', 'Simple and Compound Interest', 'साधारण और चक्रवृद्धि ब्याज'],
  ratio: ['ratio', 'Ratio and Proportion', 'अनुपात और समानुपात'],
  tw: ['time-and-work', 'Time and Work', 'समय और कार्य'],
  std: ['speed-distance-time', 'Time, Speed and Distance', 'समय, चाल और दूरी'],
  avg: ['averages', 'Averages and Ages', 'औसत और आयु'],
  ns: ['number-system', 'Number System', 'संख्या पद्धति'],
  mens: ['mensuration', 'Mensuration', 'क्षेत्रमिति'],
  mix: ['mixtures-partnership', 'Mixtures and Partnership', 'मिश्रण और साझेदारी'],
  simp: ['simplification', 'Simplification', 'सरलीकरण'],
  pnc: ['permutation-probability', 'Permutation, Combination and Probability', 'क्रमचय, संचय और प्रायिकता'],
  clk: ['clock-calendar', 'Clock and Calendar', 'घड़ी और कैलेंडर'],
} as const;

const nCr = (n: number, k: number) => { let r = 1; for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i; return Math.round(r); };
const rs = (n: number) => `₹${n.toLocaleString('en-IN')}`;

const specs: Spec[] = [
  { tpl: 'PCT', exams: EX, subject: S, topic: T.pct, n: 14, diff: 'EASY', fn: (r) => {
    const p = r.pick([5, 8, 12, 15, 18, 20, 25, 35, 40, 45]); const n = r.int(4, 90) * 20; const a = (p * n) / 100;
    return { en: `What is ${p}% of ${n}?`, hi: `${n} का ${p}% कितना होता है?`, opts: numOpts(a, r), sol: `${p}/100 × ${n} = ${fmt(a)}` };
  } },
  { tpl: 'PCTNET', exams: EX, subject: S, topic: T.pct, n: 14, fn: (r) => {
    const x = r.pick([10, 20, 25, 30, 40, 50]); const y = r.pick([10, 20, 25, 30, 40, 50]); if (x === y) return null;
    const net = x - y - (x * y) / 100;
    return { en: `A price is first increased by ${x}% and then decreased by ${y}%. What is the net percentage change in the price? (Give increase as +, decrease as −)`, hi: `किसी मूल्य में पहले ${x}% की वृद्धि की गई और फिर ${y}% की कमी। मूल्य में कुल प्रतिशत परिवर्तन क्या है? (वृद्धि +, कमी −)`,
      opts: numOpts(net, r, (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${fmt(Math.abs(v))}%`), sol: `Net = ${x} − ${y} + (${x}×(−${y}))/100 = ${fmt(net)}%` };
  } },
  { tpl: 'PCTPASS', exams: EX, subject: S, topic: T.pct, n: 10, fn: (r) => {
    const total = r.pick([400, 500, 600, 800, 1000, 1200]); const p = r.pick([40, 45, 50, 60, 65, 70, 75]); const a = (total * p) / 100; if (!Number.isInteger(a)) return null;
    return { en: `In an examination ${total} students appeared and ${p}% passed. How many students failed?`, hi: `एक परीक्षा में ${total} छात्र बैठे और ${p}% उत्तीर्ण हुए। कितने छात्र अनुत्तीर्ण हुए?`, opts: numOpts(total - a, r), diff: 'EASY', sol: `Failed = ${100 - p}% of ${total} = ${total - a}` };
  } },
  { tpl: 'PLPCT', exams: EX, subject: S, topic: T.pl, n: 14, fn: (r) => {
    const cp = r.int(4, 60) * 50; const p = r.pick([10, 12.5, 15, 20, 25, 30, 40]); const sp = cp * (1 + p / 100); if (!Number.isInteger(sp)) return null;
    return { en: `An article bought for ${rs(cp)} is sold for ${rs(sp)}. Find the profit percentage.`, hi: `${rs(cp)} में खरीदी गई वस्तु ${rs(sp)} में बेची गई। लाभ प्रतिशत ज्ञात कीजिए।`, opts: numOpts(p, r, (v) => `${fmt(v)}%`), sol: `Profit = ${sp - cp}; % = ${sp - cp}/${cp} × 100 = ${fmt(p)}%`, diff: 'EASY' };
  } },
  { tpl: 'PLSP', exams: EX, subject: S, topic: T.pl, n: 14, fn: (r) => {
    const cp = r.int(5, 80) * 40; const p = r.pick([5, 10, 15, 20, 25, 30]); const sp = (cp * (100 + p)) / 100; if (!Number.isInteger(sp)) return null;
    return { en: `A shopkeeper buys an item for ${rs(cp)} and wants a profit of ${p}%. At what price should he sell it?`, hi: `एक दुकानदार ${rs(cp)} में वस्तु खरीदता है और ${p}% लाभ चाहता है। उसे वस्तु किस मूल्य पर बेचनी चाहिए?`, opts: numOpts(sp, r, rs), sol: `SP = ${cp} × ${100 + p}/100 = ${sp}` };
  } },
  { tpl: 'PLCPFROMLOSS', exams: EX, subject: S, topic: T.pl, n: 10, fn: (r) => {
    const sp = r.int(10, 90) * 30; const l = r.pick([10, 20, 25]); const cp = (sp * 100) / (100 - l); if (!Number.isInteger(cp)) return null;
    return { en: `By selling an article for ${rs(sp)}, a man loses ${l}%. What is the cost price of the article?`, hi: `एक वस्तु ${rs(sp)} में बेचने पर व्यक्ति को ${l}% हानि होती है। वस्तु का क्रय मूल्य क्या है?`, opts: numOpts(cp, r, rs), sol: `CP = SP × 100/(100−${l}) = ${cp}` };
  } },
  { tpl: 'DISC', exams: EX, subject: S, topic: T.pl, n: 12, fn: (r) => {
    const mp = r.int(5, 60) * 100; const d1 = r.pick([10, 20, 25, 30, 40]); const d2 = r.pick([5, 10, 20, 25]);
    const sp = (mp * (100 - d1) * (100 - d2)) / 10000; if (!clean(sp)) return null;
    return { en: `The marked price of a jacket is ${rs(mp)}. After successive discounts of ${d1}% and ${d2}%, what is the selling price?`, hi: `एक जैकेट का अंकित मूल्य ${rs(mp)} है। क्रमागत छूट ${d1}% और ${d2}% के बाद विक्रय मूल्य क्या होगा?`, opts: numOpts(sp, r, rs), sol: `SP = ${mp} × ${100 - d1}/100 × ${100 - d2}/100 = ${fmt(sp)}`, diff: 'MEDIUM' };
  } },
  { tpl: 'DISCEQ', exams: EX, subject: S, topic: T.pl, n: 8, fn: (r) => {
    const d1 = r.pick([10, 20, 25, 30, 40]); const d2 = r.pick([10, 20, 25, 30]); const e = d1 + d2 - (d1 * d2) / 100;
    return { en: `What single discount is equivalent to two successive discounts of ${d1}% and ${d2}%?`, hi: `${d1}% और ${d2}% की दो क्रमागत छूटों के समतुल्य एकल छूट क्या है?`, opts: numOpts(e, r, (v) => `${fmt(v)}%`), sol: `${d1} + ${d2} − (${d1}×${d2})/100 = ${fmt(e)}%` };
  } },
  { tpl: 'SI', exams: EX, subject: S, topic: T.si, n: 14, diff: 'EASY', fn: (r) => {
    const p = r.int(2, 40) * 500; const rate = r.pick([4, 5, 6, 8, 10, 12]); const t = r.int(2, 6); const si = (p * rate * t) / 100;
    return { en: `Find the simple interest on ${rs(p)} at ${rate}% per annum for ${t} years.`, hi: `${rs(p)} पर ${rate}% वार्षिक दर से ${t} वर्ष का साधारण ब्याज ज्ञात कीजिए।`, opts: numOpts(si, r, rs), sol: `SI = PRT/100 = ${p}×${rate}×${t}/100 = ${si}` };
  } },
  { tpl: 'SIRATE', exams: EX, subject: S, topic: T.si, n: 10, fn: (r) => {
    const p = r.int(2, 30) * 1000; const rate = r.pick([4, 5, 6, 8, 10]); const t = r.int(2, 5); const si = (p * rate * t) / 100;
    return { en: `A sum of ${rs(p)} earns a simple interest of ${rs(si)} in ${t} years. What is the rate of interest per annum?`, hi: `${rs(p)} की राशि ${t} वर्ष में ${rs(si)} साधारण ब्याज अर्जित करती है। वार्षिक ब्याज दर क्या है?`, opts: numOpts(rate, r, (v) => `${fmt(v)}%`), sol: `R = SI×100/(P×T) = ${rate}%` };
  } },
  { tpl: 'CI2', exams: EX, subject: S, topic: T.si, n: 14, fn: (r) => {
    const p = r.int(1, 16) * 2500; const rate = r.pick([4, 5, 8, 10, 12, 20]); const ci = p * (Math.pow(1 + rate / 100, 2) - 1); if (!clean(ci)) return null;
    return { en: `What is the compound interest on ${rs(p)} for 2 years at ${rate}% per annum, compounded annually?`, hi: `${rs(p)} पर ${rate}% वार्षिक दर से 2 वर्ष का चक्रवृद्धि ब्याज (वार्षिक संयोजन) क्या होगा?`, opts: numOpts(+ci.toFixed(2), r, rs), sol: `A = ${p}(1+${rate}/100)² = ${fmt(p + ci)}; CI = ${fmt(ci)}`, diff: 'MEDIUM' };
  } },
  { tpl: 'CIDIFF', exams: EX, subject: S, topic: T.si, n: 8, fn: (r) => {
    const p = r.int(1, 12) * 2500; const rate = r.pick([4, 5, 10, 20]); const d = (p * rate * rate) / 10000; if (!clean(d)) return null;
    return { en: `What is the difference between the compound interest and simple interest on ${rs(p)} for 2 years at ${rate}% per annum?`, hi: `${rs(p)} पर ${rate}% वार्षिक दर से 2 वर्ष के चक्रवृद्धि और साधारण ब्याज का अंतर क्या है?`, opts: numOpts(d, r, rs), sol: `Difference = P(R/100)² = ${fmt(d)}`, diff: 'MEDIUM' };
  } },
  { tpl: 'RATIO2', exams: EX, subject: S, topic: T.ratio, n: 12, diff: 'EASY', fn: (r) => {
    const a = r.int(1, 8); const b = r.int(1, 9); if (a === b || gcd(a, b) !== 1) return null; const k = r.int(3, 20); const total = (a + b) * k;
    return { en: `${rs(total)} is divided between A and B in the ratio ${a} : ${b}. What is A's share?`, hi: `${rs(total)} को A और B में ${a} : ${b} के अनुपात में बाँटा गया। A का हिस्सा क्या है?`, opts: numOpts(a * k, r, rs), sol: `A = ${a}/${a + b} × ${total} = ${a * k}` };
  } },
  { tpl: 'RATIO3', exams: EX, subject: S, topic: T.ratio, n: 10, fn: (r) => {
    const a = r.int(1, 6), b = r.int(2, 8), c = r.int(3, 9); if (new Set([a, b, c]).size < 3) return null; const k = r.int(2, 15);
    return { en: `The ratio of the ages of A, B and C is ${a} : ${b} : ${c}. If their total age is ${(a + b + c) * k} years, what is the age of C?`, hi: `A, B और C की आयु का अनुपात ${a} : ${b} : ${c} है। यदि उनकी कुल आयु ${(a + b + c) * k} वर्ष है, तो C की आयु क्या है?`, opts: numOpts(c * k, r, (v) => `${v} years`), sol: `C = ${c}/${a + b + c} × ${(a + b + c) * k} = ${c * k}` };
  } },
  { tpl: 'PROP', exams: EX, subject: S, topic: T.ratio, n: 8, diff: 'EASY', fn: (r) => {
    const a = r.int(2, 12), b = r.int(2, 12), c = r.int(2, 12); const x = (b * c) / a; if (!Number.isInteger(x) || a === b) return null;
    return { en: `If ${a} pens cost ${rs(b * 10)}, how much will ${c} pens cost?`, hi: `यदि ${a} पेन की कीमत ${rs(b * 10)} है, तो ${c} पेन की कीमत कितनी होगी?`, opts: numOpts(x * 10, r, rs), sol: `Cost of 1 pen = ${(b * 10) / a}; × ${c} = ${x * 10}` };
  } },
  { tpl: 'TW2', exams: EX, subject: S, topic: T.tw, n: 14, fn: (r) => {
    const a = r.pick([6, 10, 12, 15, 20, 24, 30, 36, 40, 60]); const b = r.pick([6, 10, 12, 15, 20, 24, 30, 36, 40, 60]); if (a >= b) return null; const t = (a * b) / (a + b); if (!Number.isInteger(t)) return null;
    return { en: `A can complete a piece of work in ${a} days and B can complete it in ${b} days. Working together, in how many days will they finish it?`, hi: `A किसी कार्य को ${a} दिनों में तथा B ${b} दिनों में पूरा कर सकता है। साथ मिलकर वे उसे कितने दिनों में पूरा करेंगे?`, opts: numOpts(t, r, (v) => `${v} days`), sol: `Time = ab/(a+b) = ${a}×${b}/${a + b} = ${t} days` };
  } },
  { tpl: 'TWALONE', exams: EX, subject: S, topic: T.tw, n: 10, fn: (r) => {
    const a = r.pick([10, 12, 15, 20, 30]); const t = r.pick([4, 5, 6, 7.5, 8, 10, 12]); const b = (a * t) / (a - t); if (a <= t || !Number.isInteger(b)) return null;
    return { en: `A and B together can do a job in ${t} days. A alone can do it in ${a} days. In how many days can B alone do it?`, hi: `A और B मिलकर एक कार्य ${t} दिनों में कर सकते हैं। A अकेला उसे ${a} दिनों में कर सकता है। B अकेला उसे कितने दिनों में करेगा?`, opts: numOpts(b, r, (v) => `${v} days`), sol: `1/B = 1/${t} − 1/${a} → B = ${b} days`, diff: 'MEDIUM' };
  } },
  { tpl: 'PIPE', exams: EX, subject: S, topic: T.tw, n: 8, fn: (r) => {
    const a = r.pick([4, 5, 6, 8, 10, 12]); const b = r.pick([12, 15, 20, 24, 30, 40]); if (b <= a) return null; const t = (a * b) / (b - a); if (!Number.isInteger(t)) return null;
    return { en: `A tap can fill a tank in ${a} hours and an outlet pipe can empty the full tank in ${b} hours. If both are opened together, in how many hours will the empty tank be filled?`, hi: `एक नल टंकी को ${a} घंटे में भर सकता है और निकास पाइप भरी टंकी को ${b} घंटे में खाली कर सकता है। दोनों साथ खोलने पर खाली टंकी कितने घंटे में भरेगी?`, opts: numOpts(t, r, (v) => `${v} hours`), sol: `Net rate = 1/${a} − 1/${b}; time = ${t} h`, diff: 'MEDIUM' };
  } },
  { tpl: 'AVGSPEED', exams: EX, subject: S, topic: T.std, n: 12, fn: (r) => {
    const x = r.pick([20, 30, 40, 45, 50, 60, 72, 80]); const y = r.pick([30, 40, 60, 75, 90, 100, 120]); if (x >= y) return null; const v = (2 * x * y) / (x + y); if (!clean(v)) return null;
    return { en: `A car travels from P to Q at ${x} km/h and returns along the same route at ${y} km/h. What is the average speed for the whole journey (km/h)?`, hi: `एक कार P से Q तक ${x} किमी/घंटा की चाल से जाती है और उसी मार्ग से ${y} किमी/घंटा की चाल से लौटती है। पूरी यात्रा की औसत चाल (किमी/घंटा) क्या है?`, opts: numOpts(v, r), sol: `Average = 2xy/(x+y) = ${fmt(v)} km/h`, diff: 'MEDIUM' };
  } },
  { tpl: 'SDT', exams: EX, subject: S, topic: T.std, n: 12, diff: 'EASY', fn: (r) => {
    const s = r.pick([30, 40, 45, 48, 50, 54, 60, 72]); const t = r.pick([2, 3, 4, 5, 6, 7.5]); const d = s * t; if (!Number.isInteger(d)) return null;
    return { en: `A bus covers a distance of ${d} km at a uniform speed of ${s} km/h. How long does it take?`, hi: `एक बस ${s} किमी/घंटा की एकसमान चाल से ${d} किमी की दूरी तय करती है। उसे कितना समय लगता है?`, opts: numOpts(t, r, (v) => `${v} hours`), sol: `Time = ${d}/${s} = ${t} hours` };
  } },
  { tpl: 'TRAINPOLE', exams: EX, subject: S, topic: T.std, n: 10, fn: (r) => {
    const s = r.pick([36, 54, 72, 90, 108]); const ms = (s * 5) / 18; const t = r.int(4, 20); const l = ms * t;
    return { en: `A train ${l} m long runs at ${s} km/h. How many seconds does it take to cross a telegraph pole?`, hi: `${l} मीटर लंबी एक रेलगाड़ी ${s} किमी/घंटा की चाल से चलती है। वह एक टेलीग्राफ खंभे को कितने सेकंड में पार करेगी?`, opts: numOpts(t, r, (v) => `${v} seconds`), sol: `Speed = ${ms} m/s; time = ${l}/${ms} = ${t} s` };
  } },
  { tpl: 'TRAINPLAT', exams: EX, subject: S, topic: T.std, n: 10, fn: (r) => {
    const s = r.pick([36, 54, 72, 90]); const ms = (s * 5) / 18; const t = r.int(10, 40); const l = r.int(2, 12) * 25; const p = ms * t - l; if (p <= 0) return null;
    return { en: `A ${l} m long train running at ${s} km/h crosses a platform in ${t} seconds. What is the length of the platform (in metres)?`, hi: `${l} मीटर लंबी रेलगाड़ी ${s} किमी/घंटा की चाल से एक प्लेटफ़ॉर्म को ${t} सेकंड में पार करती है। प्लेटफ़ॉर्म की लंबाई (मीटर में) क्या है?`, opts: numOpts(p, r), sol: `Distance covered = ${ms}×${t} = ${ms * t} m; platform = ${ms * t} − ${l} = ${p} m`, diff: 'MEDIUM' };
  } },
  { tpl: 'TRAINOPP', exams: EX, subject: S, topic: T.std, n: 8, fn: (r) => {
    const s1 = r.pick([36, 54, 72]); const s2 = r.pick([36, 54, 72, 90]); const rel = ((s1 + s2) * 5) / 18; const t = r.int(5, 15); const tot = rel * t; if (!Number.isInteger(tot)) return null;
    const l1 = r.int(2, Math.floor(tot / 25) - 1) * 25; const l2 = tot - l1; if (l2 <= 0) return null;
    return { en: `Two trains of lengths ${l1} m and ${l2} m run in opposite directions at ${s1} km/h and ${s2} km/h. In how many seconds do they completely cross each other?`, hi: `${l1} मीटर और ${l2} मीटर लंबी दो रेलगाड़ियाँ विपरीत दिशाओं में ${s1} किमी/घंटा और ${s2} किमी/घंटा की चाल से चलती हैं। वे एक-दूसरे को कितने सेकंड में पूरी तरह पार करेंगी?`, opts: numOpts(t, r, (v) => `${v} seconds`), sol: `Relative speed = ${rel} m/s; time = ${tot}/${rel} = ${t} s`, diff: 'HARD' };
  } },
  { tpl: 'BOAT', exams: EX, subject: S, topic: T.std, n: 10, fn: (r) => {
    const x = r.int(6, 20); const y = r.int(1, 5); if (y >= x) return null; const d = r.int(2, 12) * (x - y) * (x + y) / gcd(x - y, x + y);
    const down = d / (x + y); const up = d / (x - y); if (!Number.isInteger(down) || !Number.isInteger(up) || d > 400) return null;
    return { en: `A boat's speed in still water is ${x} km/h and the stream flows at ${y} km/h. How long does it take to go ${d} km upstream?`, hi: `एक नाव की स्थिर जल में चाल ${x} किमी/घंटा और धारा की चाल ${y} किमी/घंटा है। धारा के विपरीत ${d} किमी जाने में कितना समय लगेगा?`, opts: numOpts(up, r, (v) => `${v} hours`), sol: `Upstream speed = ${x - y}; time = ${d}/${x - y} = ${up} h`, diff: 'MEDIUM' };
  } },
  { tpl: 'AVGEXCL', exams: EX, subject: S, topic: T.avg, n: 10, fn: (r) => {
    const n = r.int(5, 12); const a = r.int(20, 60); const b = a - r.int(1, 4); const x = n * a - (n - 1) * b; if (x <= 0) return null;
    return { en: `The average of ${n} numbers is ${a}. If one number is removed, the average of the remaining numbers becomes ${b}. What is the number removed?`, hi: `${n} संख्याओं का औसत ${a} है। एक संख्या हटाने पर शेष संख्याओं का औसत ${b} हो जाता है। हटाई गई संख्या क्या है?`, opts: numOpts(x, r), sol: `Removed = ${n}×${a} − ${n - 1}×${b} = ${x}`, diff: 'MEDIUM' };
  } },
  { tpl: 'AVGSIMPLE', exams: EX, subject: S, topic: T.avg, n: 10, diff: 'EASY', fn: (r) => {
    const xs = Array.from({ length: 5 }, () => r.int(10, 90)); const sum = xs.reduce((a, b) => a + b, 0); if (sum % 5) return null;
    return { en: `Find the average of ${xs.join(', ')}.`, hi: `${xs.join(', ')} का औसत ज्ञात कीजिए।`, opts: numOpts(sum / 5, r), sol: `Sum = ${sum}; average = ${sum / 5}` };
  } },
  { tpl: 'AGE', exams: EX, subject: S, topic: T.avg, n: 10, fn: (r) => {
    const k = r.int(2, 5); const son = r.int(6, 20); const sum = son * (k + 1);
    return { en: `The sum of the present ages of a father and his son is ${sum} years, and the father is ${k} times as old as the son. What is the son's present age?`, hi: `पिता और पुत्र की वर्तमान आयु का योग ${sum} वर्ष है तथा पिता की आयु पुत्र की आयु की ${k} गुनी है। पुत्र की वर्तमान आयु क्या है?`, opts: numOpts(son, r, (v) => `${v} years`), sol: `Son = ${sum}/(${k}+1) = ${son}` };
  } },
  { tpl: 'HCF', exams: EX, subject: S, topic: T.ns, n: 10, diff: 'EASY', fn: (r) => {
    const g = r.int(2, 15); const m = r.int(2, 9), n = r.int(2, 9); if (m === n || gcd(m, n) !== 1) return null;
    return { en: `Find the HCF of ${g * m} and ${g * n}.`, hi: `${g * m} और ${g * n} का महत्तम समापवर्तक (HCF) ज्ञात कीजिए।`, opts: numOpts(g, r), sol: `Both are multiples of ${g} with co-prime quotients ${m} and ${n}, so HCF = ${g}` };
  } },
  { tpl: 'LCM', exams: EX, subject: S, topic: T.ns, n: 10, fn: (r) => {
    const a = r.int(4, 30), b = r.int(4, 30), c = r.int(4, 30); if (new Set([a, b, c]).size < 3) return null; const l = lcm(lcm(a, b), c); if (l > 5000) return null;
    return { en: `Find the LCM of ${a}, ${b} and ${c}.`, hi: `${a}, ${b} और ${c} का लघुत्तम समापवर्त्य (LCM) ज्ञात कीजिए।`, opts: numOpts(l, r), sol: `LCM(${a}, ${b}, ${c}) = ${l}` };
  } },
  { tpl: 'REM', exams: EX, subject: S, topic: T.ns, n: 10, diff: 'EASY', fn: (r) => {
    const d = r.int(7, 29); const q = r.int(20, 90); const rem = r.int(1, d - 1); const n = d * q + rem;
    return { en: `What is the remainder when ${n} is divided by ${d}?`, hi: `${n} को ${d} से भाग देने पर शेषफल क्या होगा?`, opts: numOpts(rem, r), sol: `${n} = ${d}×${q} + ${rem}` };
  } },
  { tpl: 'ADDTO', exams: EX, subject: S, topic: T.ns, n: 8, fn: (r) => {
    const d = r.int(9, 29); const n = r.int(200, 900); const rem = n % d; if (rem === 0) return null;
    return { en: `What is the least number that must be added to ${n} so that the sum is exactly divisible by ${d}?`, hi: `${n} में न्यूनतम कौन-सी संख्या जोड़ें कि योग ${d} से पूर्णतः विभाज्य हो जाए?`, opts: numOpts(d - rem, r), sol: `${n} mod ${d} = ${rem}; add ${d} − ${rem} = ${d - rem}` };
  } },
  { tpl: 'UNIT', exams: EX, subject: S, topic: T.ns, n: 8, fn: (r) => {
    const b = r.pick([2, 3, 7, 8, 9, 13, 17, 19, 23]); const e = r.int(20, 99); let u = 1; for (let i = 0; i < e % 4 + 4; i++) u = (u * b) % 10;
    const cyc: number[] = []; let v = 1; for (let i = 0; i < 4; i++) { v = (v * b) % 10; cyc.push(v); } const ans = cyc[(e - 1) % 4];
    return { en: `What is the unit digit of ${b}^${e}?`, hi: `${b}^${e} का इकाई अंक क्या है?`, opts: stringOpts(String(ans), ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'].filter((x) => x !== String(ans)), r), sol: `Unit digits of powers of ${b} repeat every 4: ${cyc.join(', ')}; exponent ${e} → ${ans}`, diff: 'MEDIUM' };
  } },
  { tpl: 'SQUARE', exams: EX, subject: S, topic: T.ns, n: 8, diff: 'EASY', fn: (r) => {
    const n = r.pick([97, 98, 99, 101, 102, 103, 49, 51, 48, 52, 199, 201]); 
    return { en: `Find the value of ${n}².`, hi: `${n}² का मान ज्ञात कीजिए।`, opts: numOpts(n * n, r), sol: `${n}² = ${n * n}` };
  } },
  { tpl: 'ALG', exams: EX, subject: S, topic: T.simp, n: 8, fn: (r) => {
    const a = r.int(5, 40), b = r.int(2, 30); return { en: `Evaluate: (${a} + ${b})² − (${a} − ${b})².`, hi: `मान ज्ञात कीजिए: (${a} + ${b})² − (${a} − ${b})²।`, opts: numOpts(4 * a * b, r), sol: `(a+b)² − (a−b)² = 4ab = ${4 * a * b}` };
  } },
  { tpl: 'BODMAS', exams: EX, subject: S, topic: T.simp, n: 14, diff: 'EASY', fn: (r) => {
    const a = r.int(10, 60), b = r.int(2, 12), c = r.int(2, 12), d = r.int(2, 9) * r.int(2, 9); const e = r.pick([2, 3, 4, 6]); if (d % e) return null;
    const v = a + b * c - d / e; return { en: `Simplify: ${a} + ${b} × ${c} − ${d} ÷ ${e}`, hi: `सरल कीजिए: ${a} + ${b} × ${c} − ${d} ÷ ${e}`, opts: numOpts(v, r), sol: `${a} + ${b * c} − ${d / e} = ${v}` };
  } },
  { tpl: 'SUMN', exams: EX, subject: S, topic: T.simp, n: 8, fn: (r) => {
    const n = r.pick([20, 25, 30, 40, 45, 50, 60, 75, 100]); return { en: `Find the sum of the first ${n} natural numbers.`, hi: `पहली ${n} प्राकृत संख्याओं का योग ज्ञात कीजिए।`, opts: numOpts((n * (n + 1)) / 2, r), sol: `n(n+1)/2 = ${(n * (n + 1)) / 2}`, diff: 'EASY' };
  } },
  { tpl: 'RECT', exams: EX, subject: S, topic: T.mens, n: 10, diff: 'EASY', fn: (r) => {
    const l = r.int(8, 60), b = r.int(4, 40); if (l <= b) return null; return { en: `The length and breadth of a rectangle are ${l} m and ${b} m. What is the length of its diagonal... no: what is its area (in m²)?`.replace('length of its diagonal... no: what is its area', 'its area'), hi: `एक आयत की लंबाई ${l} मी और चौड़ाई ${b} मी है। उसका क्षेत्रफल (मी² में) क्या है?`, opts: numOpts(l * b, r), sol: `Area = ${l} × ${b} = ${l * b}` };
  } },
  { tpl: 'CIRC', exams: EX, subject: S, topic: T.mens, n: 8, fn: (r) => {
    const rad = r.pick([7, 14, 21, 28, 35]); const a = (22 * rad * rad) / 7; return { en: `Find the area of a circle of radius ${rad} cm. (Use π = 22/7)`, hi: `${rad} सेमी त्रिज्या वाले वृत्त का क्षेत्रफल ज्ञात कीजिए। (π = 22/7 लें)`, opts: numOpts(a, r, (v) => `${v} cm²`), sol: `πr² = 22/7 × ${rad}² = ${a}` };
  } },
  { tpl: 'CYL', exams: EX, subject: S, topic: T.mens, n: 8, fn: (r) => {
    const rad = r.pick([7, 14, 21]); const h = r.int(2, 20); const v = (22 * rad * rad * h) / 7; return { en: `Find the volume of a cylinder with radius ${rad} cm and height ${h} cm. (π = 22/7)`, hi: `${rad} सेमी त्रिज्या और ${h} सेमी ऊँचाई वाले बेलन का आयतन ज्ञात कीजिए। (π = 22/7)`, opts: numOpts(v, r, (x) => `${x} cm³`), sol: `πr²h = 22/7 × ${rad}² × ${h} = ${v}`, diff: 'MEDIUM' };
  } },
  { tpl: 'CUBE', exams: EX, subject: S, topic: T.mens, n: 8, fn: (r) => {
    const a = r.int(3, 20); return { en: `What is the total surface area of a cube of side ${a} cm?`, hi: `${a} सेमी भुजा वाले घन का कुल पृष्ठीय क्षेत्रफल क्या है?`, opts: numOpts(6 * a * a, r, (x) => `${x} cm²`), sol: `6a² = 6 × ${a * a} = ${6 * a * a}`, diff: 'EASY' };
  } },
  { tpl: 'TRI', exams: EX, subject: S, topic: T.mens, n: 8, fn: (r) => {
    const trip = r.pick([[3, 4, 5], [5, 12, 13], [8, 15, 17], [7, 24, 25], [9, 12, 15], [20, 21, 29]]); const k = r.int(1, 4); const [a, b, c] = trip.map((x) => x * k);
    return { en: `The sides of a right-angled triangle are ${a} cm, ${b} cm and ${c} cm. What is its area?`, hi: `एक समकोण त्रिभुज की भुजाएँ ${a} सेमी, ${b} सेमी और ${c} सेमी हैं। उसका क्षेत्रफल क्या है?`, opts: numOpts((a * b) / 2, r, (x) => `${x} cm²`), sol: `Area = ½ × ${a} × ${b} = ${(a * b) / 2}`, diff: 'MEDIUM' };
  } },
  { tpl: 'PARTNER', exams: EX, subject: S, topic: T.mix, n: 10, fn: (r) => {
    const a = r.int(2, 9) * 1000, b = r.int(2, 9) * 1000; if (a === b) return null; const profit = (a + b) / 1000 * r.int(2, 9) * 100; const share = (profit * a) / (a + b); if (!Number.isInteger(share)) return null;
    return { en: `A and B start a business investing ${rs(a)} and ${rs(b)} respectively for the same period. If the profit is ${rs(profit)}, what is A's share?`, hi: `A और B क्रमशः ${rs(a)} और ${rs(b)} लगाकर समान अवधि के लिए व्यापार शुरू करते हैं। यदि लाभ ${rs(profit)} है, तो A का हिस्सा क्या है?`, opts: numOpts(share, r, rs), sol: `Profit is shared in the ratio ${a} : ${b}; A = ${share}` };
  } },
  { tpl: 'MIXW', exams: EX, subject: S, topic: T.mix, n: 8, fn: (r) => {
    const a = r.pick([3, 4, 5]); const b = r.pick([1, 2, 3]); const tot = (a + b) * r.int(5, 12); const milk = (tot * a) / (a + b); const water = tot - milk; const c = r.pick([1, 2]) ; if (b >= a) return null;
    const w = (milk * c) / a - water; // keep milk:water = a:c
    if (!Number.isInteger(w) || w <= 0 || c <= b) return null;
    return { en: `A mixture of ${tot} litres contains milk and water in the ratio ${a} : ${b}. How many litres of water must be added to make the ratio ${a} : ${c}?`, hi: `${tot} लीटर के मिश्रण में दूध और पानी का अनुपात ${a} : ${b} है। अनुपात ${a} : ${c} करने के लिए कितना लीटर पानी मिलाना होगा?`, opts: numOpts(w, r, (v) => `${v} litres`), sol: `Milk = ${milk} L, water = ${water} L. New water = ${milk}×${c}/${a} = ${(milk * c) / a}; add ${w} L`, diff: 'HARD' };
  } },
  { tpl: 'POP', exams: EX, subject: S, topic: T.pct, n: 8, fn: (r) => {
    const p = r.int(2, 9) * 10000; const g = r.pick([5, 10, 20]); const v = p * Math.pow(1 + g / 100, 2); if (!clean(v)) return null;
    return { en: `The population of a town is ${p.toLocaleString('en-IN')}. It grows at ${g}% per year. What will the population be after 2 years?`, hi: `एक नगर की जनसंख्या ${p.toLocaleString('en-IN')} है। यह प्रति वर्ष ${g}% की दर से बढ़ती है। 2 वर्ष बाद जनसंख्या कितनी होगी?`, opts: numOpts(+v.toFixed(2), r, (x) => Math.round(x).toLocaleString('en-IN')), sol: `${p} × (1+${g}/100)² = ${fmt(v)}`, diff: 'MEDIUM' };
  } },
  { tpl: 'MEDIAN', exams: EX, subject: S, topic: T.avg, n: 8, diff: 'EASY', fn: (r) => {
    const xs = Array.from({ length: 7 }, () => r.int(3, 60)); const s = [...xs].sort((a, b) => a - b); if (new Set(xs).size < 7) return null;
    return { en: `Find the median of the data: ${xs.join(', ')}.`, hi: `आँकड़ों का माध्यिका ज्ञात कीजिए: ${xs.join(', ')}।`, opts: numOpts(s[3], r), sol: `Sorted: ${s.join(', ')}; middle value = ${s[3]}` };
  } },
  { tpl: 'NCR', exams: EX, subject: S, topic: T.pnc, n: 8, fn: (r) => {
    const n = r.int(5, 12), k = r.int(2, 4); return { en: `In how many ways can a committee of ${k} members be chosen from ${n} people?`, hi: `${n} व्यक्तियों में से ${k} सदस्यों की समिति कितने प्रकार से चुनी जा सकती है?`, opts: numOpts(nCr(n, k), r), sol: `C(${n}, ${k}) = ${nCr(n, k)}`, diff: 'MEDIUM' };
  } },
  { tpl: 'ARRANGE', exams: EX, subject: S, topic: T.pnc, n: 6, fn: (r) => {
    const n = r.int(4, 7); let f = 1; for (let i = 2; i <= n; i++) f *= i; return { en: `In how many different ways can ${n} different books be arranged on a shelf?`, hi: `${n} भिन्न-भिन्न पुस्तकों को एक शेल्फ पर कितने प्रकार से व्यवस्थित किया जा सकता है?`, opts: numOpts(f, r), sol: `${n}! = ${f}`, diff: 'EASY' };
  } },
  { tpl: 'DICE', exams: EX, subject: S, topic: T.pnc, n: 8, fn: (r) => {
    const target = r.int(3, 11); let c = 0; for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) if (a + b === target) c++;
    return { en: `Two fair dice are thrown together. What is the probability that the sum of the numbers is ${target}?`, hi: `दो निष्पक्ष पासे एक साथ फेंके जाते हैं। संख्याओं का योग ${target} होने की प्रायिकता क्या है?`, opts: (() => { const f = (n: number) => { const g = gcd(n, 36); return `${n / g}/${36 / g}`; }; const o = [f(c)]; for (const x of r.shuffle([1, 2, 3, 4, 5, 6, 7, 8].filter((v) => v !== c))) { if (!o.includes(f(x))) o.push(f(x)); if (o.length === 4) break; } return o; })(), sol: `${c} favourable outcomes out of 36`, diff: 'MEDIUM' };
  } },
  { tpl: 'CLOCK', exams: EX, subject: S, topic: T.clk, n: 10, fn: (r) => {
    const h = r.int(1, 11), m = r.pick([0, 10, 20, 30, 40, 50]); let a = Math.abs(30 * h - 5.5 * m); if (a > 180) a = 360 - a;
    return { en: `What is the angle between the hour hand and the minute hand of a clock at ${h}:${String(m).padStart(2, '0')}?`, hi: `घड़ी में ${h}:${String(m).padStart(2, '0')} बजे घंटे और मिनट की सुइयों के बीच का कोण क्या है?`, opts: numOpts(a, r, (x) => `${fmt(x)}°`), sol: `|30h − 5.5m| = |${30 * h} − ${5.5 * m}| = ${fmt(a)}° (taking the smaller angle)`, diff: 'MEDIUM' };
  } },
  { tpl: 'DAY', exams: EX, subject: S, topic: T.clk, n: 8, fn: (r) => {
    const y = r.int(2001, 2024), mo = r.int(0, 11), d = r.int(1, 28); const dt = new Date(Date.UTC(y, mo, d)); const names = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const label = dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
    return { en: `On which day of the week did ${label} fall?`, hi: `${label} को सप्ताह का कौन-सा दिन था?`, opts: stringOpts(names[dt.getUTCDay()], names.filter((n) => n !== names[dt.getUTCDay()]), r), sol: `Counting odd days gives ${names[dt.getUTCDay()]}`, diff: 'MEDIUM' };
  } },
];

export const quantQuestions: GenQ[] = expand(specs);
void near;
