/** Shared by the HTML document and single-page web runtime. */
export const GLOBAL_CSS = `
html, body { height: 100%; background: #0B1530; }
body { overscroll-behavior-y: none; -webkit-text-size-adjust: 100%; -webkit-tap-highlight-color: transparent; }
#root { display: flex; height: 100%; min-height: 100dvh; }
/* Stop double-tap zoom delay and accidental text selection on buttons. */
[role="button"], [role="radio"], [role="checkbox"], [role="tab"], button, a { touch-action: manipulation; -webkit-user-select: none; user-select: none; }
/* 16px inputs: iOS Safari zooms the page on focus for anything smaller. */
input, textarea, select { font-size: 16px !important; caret-color: #92400E; }
* { scrollbar-width: thin; scrollbar-color: #94A3B8 transparent; }
a { text-underline-offset: 3px; }
[data-typography="page"], [data-typography="section"], [role="heading"] { text-wrap: balance; }
[data-prose="true"] { text-wrap: pretty; overflow-wrap: anywhere; }
[data-testid="home-banner-track"] { scroll-snap-type: x mandatory; scroll-padding-left: 20px; }
[data-testid="home-banner-slide"] { scroll-snap-align: start; }
@media (hover: hover) {
  :is([role="button"], [role="tab"], [role="radio"]):not([aria-disabled="true"]):hover { filter: brightness(0.96); }
}
:is(button, [role="button"], [role="tab"], [role="radio"], [role="checkbox"]):not([aria-disabled="true"]):not(:disabled):active { filter: brightness(0.9); }
[aria-disabled="true"] { cursor: default; }
::selection { background: #FDE68A; color: #1F2937; }
input:focus-visible, textarea:focus-visible { outline: 2px solid #92400E; outline-offset: -2px; border-radius: 6px; }
:focus-visible { outline: 2px solid #B45309 !important; outline-offset: -3px; }
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation-duration: 0.01ms !important; animation-iteration-count: 1 !important; transition-duration: 0.01ms !important; scroll-behavior: auto !important; }
}
`;
