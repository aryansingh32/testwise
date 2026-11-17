import { type GenQ, type Spec, expand, fmt, gcd, numOpts, stringOpts } from './core';

const W = 360, H = 240;
const svg = (body: string, w = W, h = H) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#ffffff"/>${body}</svg>`;
const ink = '#1f2937';
const txt = (x: number, y: number, t: string, o: { size?: number; bold?: boolean; end?: boolean; rot?: string } = {}) =>
  `<text x="${x}" y="${y}" font-family="DejaVu Sans, Inter, Lato, sans-serif" font-size="${o.size ?? 15}" fill="${ink}" text-anchor="${o.end ? 'end' : 'middle'}"${o.bold ? ' font-weight="bold"' : ''}${o.rot ? ` transform="${o.rot}"` : ''}>${t}</text>`;
const line = (a: [number, number], b: [number, number], o = '') => `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="${ink}" stroke-width="2" ${o}/>`;
const poly = (pts: [number, number][], fill = '#e0e7ff') => `<polygon points="${pts.map((p) => p.join(',')).join(' ')}" fill="${fill}" stroke="${ink}" stroke-width="2"/>`;

const rightTriangle = (a: string, b: string, c: string) =>
  svg(`${poly([[60, 190], [280, 190], [60, 50]])}<rect x="60" y="170" width="20" height="20" fill="none" stroke="${ink}" stroke-width="1.5"/>${txt(170, 214, a)}${txt(36, 124, b)}${txt(190, 108, c, { rot: 'rotate(-34 190 108)' })}${txt(52, 212, 'B')}${txt(292, 206, 'C')}${txt(52, 46, 'A')}`);

const triangleAngles = (x: string, y: string, z: string) =>
  svg(`${poly([[40, 200], [320, 200], [150, 40]], '#fef3c7')}${txt(78, 190, x)}${txt(284, 190, y)}${txt(150, 80, z)}${txt(30, 216, 'P')}${txt(332, 216, 'Q')}${txt(150, 30, 'R')}`);

const circle = (label: string, kind: 'radius' | 'diameter') => {
  const body = kind === 'radius'
    ? `<circle cx="180" cy="120" r="90" fill="#dbeafe" stroke="${ink}" stroke-width="2"/><circle cx="180" cy="120" r="3" fill="${ink}"/>${line([180, 120], [270, 120])}${txt(225, 110, label)}${txt(180, 140, 'O')}`
    : `<circle cx="180" cy="120" r="90" fill="#dbeafe" stroke="${ink}" stroke-width="2"/>${line([90, 120], [270, 120])}${txt(180, 108, label)}${txt(78, 124, 'A')}${txt(282, 124, 'B')}<circle cx="180" cy="120" r="3" fill="${ink}"/>`;
  return svg(body);
};

const rectangle = (l: string, b: string) =>
  svg(`<rect x="50" y="40" width="260" height="150" fill="#dcfce7" stroke="${ink}" stroke-width="2"/>${line([50, 190], [310, 40], 'stroke-dasharray="6 4"')}${txt(180, 214, l)}${txt(26, 120, b)}${txt(40, 208, 'A')}${txt(322, 208, 'B')}${txt(322, 36, 'C')}${txt(40, 36, 'D')}`);

const parallel = (given: string, ask: string, same: boolean) =>
  svg(`${line([30, 80], [330, 80])}${line([30, 170], [330, 170])}${line([120, 200], [240, 50])}${txt(40, 70, 'l')}${txt(40, 160, 'm')}${same ? txt(240, 72, given) + txt(166, 162, ask) : txt(244, 102, given) + txt(166, 162, ask)}`);

const barChart = (title: string, labels: string[], vals: number[], unit: string) => {
  const max = Math.max(...vals); const top = Math.ceil(max / 10) * 10; const bw = 36, gap = 20, x0 = 56, base = 200, hh = 150;
  let b = `${txt(W / 2, 22, title, { bold: true })}${line([x0 - 6, base], [W - 16, base])}${line([x0 - 6, base], [x0 - 6, base - hh - 6])}`;
  for (let t = 0; t <= 4; t++) { const y = base - (hh * t) / 4; b += `<line x1="${x0 - 10}" y1="${y}" x2="${x0 - 6}" y2="${y}" stroke="${ink}"/>${txt(x0 - 14, y + 5, fmt((top * t) / 4), { size: 11, end: true })}`; }
  vals.forEach((v, i) => {
    const h = (hh * v) / top; const x = x0 + i * (bw + gap);
    b += `<rect x="${x}" y="${base - h}" width="${bw}" height="${h}" fill="#6366f1"/>${txt(x + bw / 2, base - h - 5, String(v), { size: 11 })}${txt(x + bw / 2, base + 16, labels[i], { size: 12 })}`;
  });
  return svg(b + txt(W / 2, 234, unit, { size: 11 }), W, H);
};

const EX = ['ssc-cgl', 'banking', 'railway', 'ssc-chsl'] as const;
const SCH = ['class-8', 'class-9', 'class-10'] as const;
const GEO = ['geometry', 'Geometry', 'ज्यामिति'] as const;
const DI = ['data-interpretation', 'Data Interpretation', 'आँकड़ा व्याख्या'] as const;
const years = ['2019', '2020', '2021', '2022', '2023'];

const specs: Spec[] = [
  { tpl: 'FIGHYP', exams: SCH, subject: 'mathematics', topic: GEO, n: 12, diff: 'EASY', fn: (r) => {
    const [a, b, c] = r.pick([[3, 4, 5], [5, 12, 13], [8, 15, 17], [6, 8, 10], [9, 12, 15], [7, 24, 25]]).map((x) => x * r.pick([1, 2, 3]));
    return { en: `In the figure, triangle ABC is right-angled at B with AB = ${b} cm and BC = ${a} cm. Find the length of AC.`, hi: `आकृति में त्रिभुज ABC में B पर समकोण है, AB = ${b} सेमी और BC = ${a} सेमी। AC की लंबाई ज्ञात कीजिए।`, fig: rightTriangle(`${a} cm`, `${b} cm`, '?'), opts: numOpts(c, r, (v) => `${fmt(v)} cm`), sol: `AC² = ${a}² + ${b}² = ${a * a + b * b}, so AC = ${c} cm` };
  } },
  { tpl: 'FIGTRI', exams: SCH, subject: 'mathematics', topic: GEO, n: 12, diff: 'EASY', fn: (r) => {
    const p = r.int(30, 80), q = r.int(30, 80); const z = 180 - p - q; if (z < 20) return null;
    return { en: `In the figure, ∠P = ${p}° and ∠Q = ${q}°. Find ∠R.`, hi: `आकृति में ∠P = ${p}° और ∠Q = ${q}° है। ∠R ज्ञात कीजिए।`, fig: triangleAngles(`${p}°`, `${q}°`, '?'), opts: numOpts(z, r, (v) => `${v}°`), sol: `Angle sum = 180°, so ∠R = 180 − ${p} − ${q} = ${z}°` };
  } },
  { tpl: 'FIGCIRC', exams: SCH, subject: 'mathematics', topic: GEO, n: 12, fn: (r) => {
    const rad = r.pick([7, 14, 21, 3.5, 10.5]); const area = (22 * rad * rad) / 7; const circ = (44 * rad) / 7; const ask = r.pick(['area', 'circumference'] as const);
    return { en: `The figure shows a circle with centre O and radius ${rad} cm. Find its ${ask}. (π = 22/7)`, hi: `आकृति में O केंद्र और ${rad} सेमी त्रिज्या वाला एक वृत्त है। उसका ${ask === 'area' ? 'क्षेत्रफल' : 'परिधि'} ज्ञात कीजिए। (π = 22/7)`, fig: circle(`${rad} cm`, 'radius'), opts: numOpts(ask === 'area' ? area : circ, r, (v) => `${fmt(v)} ${ask === 'area' ? 'cm²' : 'cm'}`), sol: ask === 'area' ? `πr² = 22/7 × ${rad}² = ${fmt(area)}` : `2πr = 2 × 22/7 × ${rad} = ${fmt(circ)}` };
  } },
  { tpl: 'FIGDIAM', exams: SCH, subject: 'mathematics', topic: GEO, n: 8, fn: (r) => {
    const d = r.pick([14, 28, 42, 21, 35]); const a = (22 * (d / 2) * (d / 2)) / 7;
    return { en: `AB is a diameter of the circle shown and AB = ${d} cm. What is the area of the circle? (π = 22/7)`, hi: `दिखाए गए वृत्त का व्यास AB = ${d} सेमी है। वृत्त का क्षेत्रफल क्या है? (π = 22/7)`, fig: circle(`${d} cm`, 'diameter'), opts: numOpts(a, r, (v) => `${fmt(v)} cm²`), sol: `r = ${d / 2}; area = 22/7 × ${d / 2}² = ${fmt(a)}` };
  } },
  { tpl: 'FIGDIAG', exams: [...SCH, 'ssc-cgl', 'railway'], subject: 'mathematics', topic: GEO, n: 10, fn: (r) => {
    const [l, b, d] = r.pick([[4, 3, 5], [12, 5, 13], [15, 8, 17], [24, 7, 25]]).map((x) => x * r.pick([1, 2]));
    return { en: `In rectangle ABCD shown, AB = ${l} cm and BC = ${b} cm. Find the length of diagonal AC.`, hi: `दिखाए गए आयत ABCD में AB = ${l} सेमी और BC = ${b} सेमी है। विकर्ण AC की लंबाई ज्ञात कीजिए।`, fig: rectangle(`${l} cm`, `${b} cm`), opts: numOpts(d, r, (v) => `${v} cm`), sol: `AC = √(${l}² + ${b}²) = ${d} cm` };
  } },
  { tpl: 'FIGPAR', exams: SCH, subject: 'mathematics', topic: GEO, n: 10, diff: 'MEDIUM', fn: (r) => {
    const a = r.int(40, 130); const same = r.next() < 0.5; const ans = same ? a : 180 - a;
    return { en: `In the figure, lines l and m are parallel and cut by a transversal. One marked angle is ${a}°. Find the angle marked x (figure not to scale). (${same ? 'x and the given angle are corresponding angles' : 'x and the given angle are co-interior angles'}.)`, hi: `आकृति में रेखाएँ l और m समांतर हैं और एक तिर्यक रेखा से कटती हैं। एक चिह्नित कोण ${a}° है। चिह्नित कोण x ज्ञात कीजिए।`, fig: parallel(`${a}°`, 'x', same), opts: numOpts(ans, r, (v) => `${v}°`), sol: same ? `Corresponding angles are equal: x = ${a}°` : `Co-interior angles add to 180°: x = ${180 - a}°` };
  } },
  { tpl: 'FIGBARSUM', exams: EX, subject: 'quantitative-aptitude', topic: DI, n: 14, fn: (r) => {
    const v = years.map(() => r.int(2, 9) * 10);
    return { en: `The bar chart shows the number of books sold (in hundreds) by a shop from 2019 to 2023. What is the total number of books sold (in hundreds) over the five years?`, hi: `बार चार्ट में 2019 से 2023 तक एक दुकान द्वारा बेची गई पुस्तकों की संख्या (सैकड़ों में) दिखाई गई है। पाँच वर्षों में कुल कितनी पुस्तकें (सैकड़ों में) बिकीं?`, fig: barChart('Books sold (in hundreds)', years, v, 'Year'), opts: numOpts(v.reduce((a, b) => a + b, 0), r), sol: `${v.join(' + ')} = ${v.reduce((a, b) => a + b, 0)}`, diff: 'EASY' };
  } },
  { tpl: 'FIGBARPCT', exams: EX, subject: 'quantitative-aptitude', topic: DI, n: 14, fn: (r) => {
    const v = years.map(() => r.int(2, 9) * 10); const i = r.int(0, 3); const a = v[i], b = v[i + 1]; const p = ((b - a) / a) * 100; if (a === b) return null;
    return { en: `Using the bar chart, what is the percentage ${p > 0 ? 'increase' : 'decrease'} in the number of books sold from ${years[i]} to ${years[i + 1]}?`, hi: `बार चार्ट के आधार पर ${years[i]} से ${years[i + 1]} तक बेची गई पुस्तकों की संख्या में प्रतिशत ${p > 0 ? 'वृद्धि' : 'कमी'} कितनी है?`, fig: barChart('Books sold (in hundreds)', years, v, 'Year'), opts: numOpts(Math.abs(+p.toFixed(2)), r, (x) => `${fmt(x)}%`), sol: `|${b} − ${a}|/${a} × 100 = ${fmt(Math.abs(p))}%` };
  } },
  { tpl: 'FIGBARAVG', exams: EX, subject: 'quantitative-aptitude', topic: DI, n: 10, fn: (r) => {
    const v = years.map(() => r.int(2, 9) * 10); const sum = v.reduce((a, b) => a + b, 0); const avg = sum / 5; if (!Number.isInteger(avg)) return null;
    return { en: `From the bar chart, what is the average number of books sold (in hundreds) per year?`, hi: `बार चार्ट से प्रति वर्ष बेची गई पुस्तकों की औसत संख्या (सैकड़ों में) कितनी है?`, fig: barChart('Books sold (in hundreds)', years, v, 'Year'), opts: numOpts(avg, r), sol: `${sum} ÷ 5 = ${avg}`, diff: 'EASY' };
  } },
  { tpl: 'FIGBARMAX', exams: EX, subject: 'quantitative-aptitude', topic: DI, n: 8, fn: (r) => {
    const v = years.map(() => r.int(2, 9) * 10); const m = Math.max(...v); if (v.filter((x) => x === m).length > 1) return null; const ans = years[v.indexOf(m)];
    return { en: `In which year were the maximum number of books sold according to the bar chart?`, hi: `बार चार्ट के अनुसार किस वर्ष सबसे अधिक पुस्तकें बिकीं?`, fig: barChart('Books sold (in hundreds)', years, v, 'Year'), opts: stringOpts(ans, years.filter((y) => y !== ans), r), sol: `The tallest bar is ${ans} (${m} hundred)`, diff: 'EASY' };
  } },
];
void gcd;

export const figureQuestions: GenQ[] = expand(specs);
