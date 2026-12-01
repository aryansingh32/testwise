import katex from 'katex';
import 'katex/dist/katex.min.css';
import { Fragment, useMemo } from 'react';

/** Renders text with inline $...$ and display $$...$$ maths using KaTeX. Plain text is escaped by React. */
export function MathText({ text, className }: { text: string | null | undefined; className?: string }) {
  const parts = useMemo(() => {
    if (!text) return [];
    const tokenRe = /(\$\$[\s\S]+?\$\$|\$(?!\s)(?:\\.|[^$\\])*[^\s$\\]\$|\$(?:\\.|[^$\\\s])\$|\\\$)/g;
    const out: ({ math: string; display: boolean } | { text: string })[] = [];
    let last = 0;
    for (const match of text.matchAll(tokenRe)) {
      const idx = match.index ?? 0;
      if (idx > last) out.push({ text: text.slice(last, idx) });
      const token = match[0];
      last = idx + token.length;
      if (token === '\\$') {
        out.push({ text: '$' });
        continue;
      }
      const display = token.startsWith('$$');
      const inner = display ? token.slice(2, -2) : token.slice(1, -1);
      // Avoid hijacking ordinary currency prose like "$10 and $20".
      if (!display && /^\d[\d,.]*\s+[a-z]{2,}/i.test(inner) && !/[\\^_{}=+\-*/]/.test(inner)) {
        out.push({ text: token });
        continue;
      }
      try {
        out.push({
          math: katex.renderToString(inner, { throwOnError: false, displayMode: display }),
          display,
        });
      } catch {
        out.push({ text: token });
      }
    }
    if (last < text.length) out.push({ text: text.slice(last) });
    return out;
  }, [text]);

  return (
    <span className={className}>
      {parts.map((p, i) =>
        'math' in p ? (
          <span
            key={i}
            className={p.display ? 'my-1 block overflow-x-auto' : undefined}
            dangerouslySetInnerHTML={{ __html: p.math }}
          />
        ) : (
          <Fragment key={i}>{p.text}</Fragment>
        ),
      )}
    </span>
  );
}
