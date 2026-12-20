import { parseMathSegments } from '@testwise/shared';

/**
 * Turns inline and display LaTeX (`$...$`, `$$...$$`, `\(...\)`, `\[...\]`, `\begin{...}`)
 * into readable Unicode for React Native while preserving currency amounts such as `$50` or `$10 - $20`.
 */
const SUP: Record<string, string> = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '+': '⁺', '-': '⁻', '=': '⁼', '(': '⁽', ')': '⁾', n: 'ⁿ', i: 'ⁱ', x: 'ˣ', y: 'ʸ', a: 'ᵃ', b: 'ᵇ', c: 'ᶜ', d: 'ᵈ', e: 'ᵉ', f: 'ᶠ', g: 'ᵍ', h: 'ʰ', j: 'ʲ', k: 'ᵏ', l: 'ˡ', m: 'ᵐ', o: 'ᵒ', p: 'ᵖ', r: 'ʳ', s: 'ˢ', t: 'ᵗ', u: 'ᵘ', v: 'ᵛ', w: 'ʷ', z: 'ᶻ' };
const SUB: Record<string, string> = { '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄', '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉', '+': '₊', '-': '₋', '=': '₌', '(': '₍', ')': '₎', a: 'ₐ', e: 'ₑ', h: 'ₕ', i: 'ᵢ', j: 'ⱼ', k: 'ₖ', l: 'ₗ', m: 'ₘ', n: 'ₙ', o: 'ₒ', p: 'ₚ', r: 'ᵣ', s: 'ₛ', t: 'ₜ', u: 'ᵤ', v: 'ᵥ', x: 'ₓ' };
const SYMBOLS: Record<string, string> = {
  '\\times': '×', '\\cdot': '·', '\\div': '÷', '\\pm': '±', '\\mp': '∓', '\\le': '≤', '\\leq': '≤', '\\ge': '≥', '\\geq': '≥', '\\neq': '≠', '\\ne': '≠',
  '\\approx': '≈', '\\equiv': '≡', '\\cong': '≅', '\\infty': '∞', '\\pi': 'π', '\\theta': 'θ', '\\alpha': 'α', '\\beta': 'β', '\\gamma': 'γ', '\\delta': 'δ', '\\Delta': 'Δ',
  '\\lambda': 'λ', '\\mu': 'μ', '\\omega': 'ω', '\\Omega': 'Ω', '\\sigma': 'σ', '\\Sigma': 'Σ', '\\rho': 'ρ', '\\phi': 'φ', '\\circ': '°', '\\degree': '°',
  '\\rightarrow': '→', '\\to': '→', '\\Rightarrow': '⇒', '\\implies': '⇒', '\\iff': '⇔', '\\angle': '∠', '\\triangle': '△', '\\perp': '⊥', '\\parallel': '∥', '\\sum': 'Σ', '\\int': '∫',
  '\\therefore': '∴', '\\because': '∵', '\\ldots': '…', '\\cdots': '⋯', '\\dots': '…', '\\prime': '′', '\\quad': '  ', '\\qquad': '   ', '\\ell': 'ℓ', '\\tau': 'τ', '\\varepsilon': 'ε', '\\epsilon': 'ε',
  '\\Lambda': 'Λ', '\\Gamma': 'Γ', '\\psi': 'ψ', '\\Phi': 'Φ', '\\Psi': 'Ψ', '\\eta': 'η', '\\kappa': 'κ', '\\nu': 'ν', '\\xi': 'ξ', '\\zeta': 'ζ', '\\chi': 'χ', '\\varphi': 'φ',
  '\\longrightarrow': '⟶', '\\leftarrow': '←', '\\leftrightarrow': '↔', '\\Leftrightarrow': '⇔', '\\partial': '∂', '\\nabla': '∇', '\\forall': '∀', '\\exists': '∃', '\\sim': '∼', '\\propto': '∝',
  '\\subset': '⊂', '\\subseteq': '⊆', '\\supset': '⊃', '\\supseteq': '⊇', '\\notin': '∉', '\\emptyset': '∅', '\\oint': '∮', '\\prod': '∏', '\\mid': '∣', '\\lvert': '|', '\\rvert': '|', '\\langle': '⟨', '\\rangle': '⟩', '\\lceil': '⌈', '\\rceil': '⌉', '\\lfloor': '⌊', '\\rfloor': '⌋', '\\lbrace': '{', '\\rbrace': '}', '\\\\': ' ; ', '\\&': '&', '\\!': '',
  '\\in': '∈', '\\cup': '∪', '\\cap': '∩', '\\%': '%', '\\,': ' ', '\\;': ' ', '\\:': ' ', '\\ ': ' ', '\\left': '', '\\right': '',
};
const SORTED_SYMBOLS = Object.entries(SYMBOLS).sort((a, b) => b[0].length - a[0].length);

const script = (s: string, map: Record<string, string>) => [...s].map((c) => map[c] ?? c).join('');

function convert(tex: string): string {
  let s = tex.replace(/\\dfrac|\\tfrac/g, '\\frac');
  s = s.replace(/\\(?:sin|cos|tan|cot|sec|csc|cosec|arcsin|arccos|arctan|log|ln|lg|lim|arg|exp|max|min|det|gcd|lcm|mod|pmod)\b/g, (m) => m.slice(1));
  for (const [k, v] of SORTED_SYMBOLS) s = s.split(k).join(v);
  for (let i = 0; i < 6; i++) {
    s = s.replace(/\^\{([^{}]*)\}/g, (_, a) => script(a, SUP)).replace(/\^([A-Za-z0-9+\-=()])/g, (_, a) => script(a, SUP));
    s = s.replace(/_\{([^{}]*)\}/g, (_, a) => script(a, SUB)).replace(/_([A-Za-z0-9+\-=()])/g, (_, a) => script(a, SUB));
    s = s.replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, (_, a, b) => `${a.length > 1 ? `(${a})` : a}⁄${b.length > 1 ? `(${b})` : b}`);
    s = s.replace(/\\binom\{([^{}]*)\}\{([^{}]*)\}/g, (_, n, k) => `C(${n},${k})`);
    s = s.replace(/\\sqrt\[([^{}\]]*)\]\{([^{}]*)\}/g, (_, n, a) => `${script(n, SUP)}√${a.length > 1 ? `(${a})` : a}`);
    s = s.replace(/\\sqrt\{([^{}]*)\}/g, (_, a) => `√${a.length > 1 ? `(${a})` : a}`);
    s = s.replace(/\\(?:text|mathrm|mathbf|boldsymbol|textbf|operatorname|mathit|mathcal|textit|mbox|rm)\{([^{}]*)\}/g, '$1');
    s = s.replace(/\\dfrac/g, '\\frac').replace(/\\stackrel\{([^{}]*)\}\{([^{}]*)\}/g, '$2');
    s = s.replace(/\\mathbb\{([^{}]*)\}/g, (_, a) => ({ R: 'ℝ', N: 'ℕ', Z: 'ℤ', Q: 'ℚ', C: 'ℂ' } as Record<string, string>)[a] ?? a);
    s = s.replace(/\\(?:vec|overrightarrow)\{([^{}]*)\}/g, '$1\u20D7').replace(/\\hat\{([^{}]*)\}/g, '$1\u0302').replace(/\\(?:bar|overline)\{([^{}]*)\}/g, '$1\u0304');
    s = s.replace(/\\(?:begin|end)\{[^{}]*\}(?:\{[^{}]*\})?/g, ' ');
  }
  return s.replace(/[{}]/g, '').replace(/\\/g, '').replace(/[ \t]{2,}/g, ' ').trim();
}

export function formatMath(text: string | null | undefined): string {
  if (!text) return '';
  return parseMathSegments(text)
    .map((seg) => (seg.kind === 'math' ? convert(seg.value) : seg.value))
    .join('');
}

/** Converts raw LaTeX expressions (e.g. `math` ContentBlock values lacking `$...$` delimiters). */
export function formatLatex(latex: string | null | undefined): string {
  if (!latex) return '';
  const trimmed = latex.trim();
  if (!trimmed) return '';
  if (
    (trimmed.startsWith('$$') && trimmed.endsWith('$$') && trimmed.length > 4) ||
    (trimmed.startsWith('\\[') && trimmed.endsWith('\\]') && trimmed.length > 4) ||
    (trimmed.startsWith('\\(') && trimmed.endsWith('\\)') && trimmed.length > 4)
  ) {
    return convert(trimmed.slice(2, -2).trim());
  }
  if (trimmed.startsWith('$') && trimmed.endsWith('$') && trimmed.length > 2 && !trimmed.slice(1, -1).includes('$')) {
    return convert(trimmed.slice(1, -1).trim());
  }
  if (parseMathSegments(trimmed).some((seg) => seg.kind === 'math')) {
    return formatMath(trimmed);
  }
  return convert(trimmed);
}

/** Normalizes safe HTML + inline LaTeX into readable text for React Native text nodes. */
export function formatRichText(text: string | null | undefined, html?: string | null): string {
  if (!html) return formatMath(text);
  const plain = html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '• ')
    .replace(/<\/(p|li|tr)>/gi, '\n')
    .replace(/<sup\b[^>]*>([\s\S]*?)<\/sup>/gi, (_, inner: string) => script(inner.replace(/<[^>]+>/g, ''), SUP))
    .replace(/<sub\b[^>]*>([\s\S]*?)<\/sub>/gi, (_, inner: string) => script(inner.replace(/<[^>]+>/g, ''), SUB))
    .replace(/<\/?(?:b|strong|i|em|u|code|pre|ul|ol|p|table|thead|tbody|tr|td|th)\b[^>]*>/gi, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .trim();
  return formatMath(plain || text);
}
