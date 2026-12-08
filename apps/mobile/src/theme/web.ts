/** Shared by the HTML document and single-page web runtime. */
export const GLOBAL_CSS = `
html { height: 100%; background: #0B1530; }
body { height: 100%; height: 100dvh; margin: 0; background: #0B1530; overscroll-behavior-y: none; -webkit-text-size-adjust: 100%; -webkit-tap-highlight-color: transparent; }
#root { display: flex; flex: 1; width: 100%; height: 100%; min-height: 100%; }
/* Stop double-tap zoom delay and accidental text selection on buttons. */
[role="button"], [role="radio"], [role="checkbox"], [role="tab"], button, a { touch-action: manipulation; -webkit-user-select: none; user-select: none; }
/* 16px inputs: iOS Safari zooms the page on focus for anything smaller. */
input, textarea, select { font-size: 16px !important; caret-color: #92400E; box-sizing: border-box; min-width: 0; max-width: 100%; }
input:focus, input:focus-visible, textarea:focus, textarea:focus-visible { outline: none !important; box-shadow: none; }
* { scrollbar-width: thin; scrollbar-color: #94A3B8 transparent; }
a { text-underline-offset: 3px; }
[data-typography="page"], [data-typography="section"], [role="heading"] { text-wrap: balance; }
[data-prose="true"] { text-wrap: pretty; overflow-wrap: anywhere; }
[data-testid="home-banner-track"] { scroll-snap-type: x mandatory; scroll-padding-left: 20px; }
[data-testid="store-banner-track"], [data-testid="store-shelf-track"] { scroll-snap-type: x proximity; scroll-padding-left: 0; }
[data-testid="home-banner-slide"], [data-testid="store-banner-slide"], [data-testid="store-shelf-item"] { scroll-snap-align: start; }
@media (hover: hover) {
  :is([role="button"], [role="tab"], [role="radio"]):not([aria-disabled="true"]):hover { filter: brightness(0.96); }
  [data-store-card="true"] { transition: transform 160ms cubic-bezier(0.16, 1, 0.3, 1), border-color 160ms ease, box-shadow 160ms cubic-bezier(0.16, 1, 0.3, 1); }
  [data-store-card="true"]:hover, [role="button"]:hover > [data-store-card="true"] { transform: translateY(-2px); border-color: #F59E0B !important; box-shadow: 0 10px 24px rgba(15, 23, 42, 0.07); }
  [data-wallet-action="true"] [data-action-well="true"] { transition: transform 150ms cubic-bezier(0.16, 1, 0.3, 1), background-color 150ms ease, border-color 150ms ease; }
  [data-wallet-action="true"]:hover [data-action-well="true"] { transform: translateY(-1px) scale(1.04); background-color: #FEF3C7 !important; border-color: #F59E0B !important; }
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
