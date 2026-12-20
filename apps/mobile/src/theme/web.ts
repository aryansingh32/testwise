/** Shared by the HTML document and single-page web runtime. */
export const GLOBAL_CSS = `
html { height: 100%; background: #171A21; }
body { height: 100%; min-height: 100dvh; margin: 0; background: #171A21; overscroll-behavior-y: none; -webkit-text-size-adjust: 100%; -webkit-tap-highlight-color: transparent; }
#root { display: flex; flex: 1; flex-direction: column; width: 100%; height: 100%; min-height: 100dvh; background: #171A21; }
#root > div { display: flex; flex: 1; flex-direction: column; min-height: 100dvh; }
/* Stop double-tap zoom delay and accidental text selection on buttons. */
[role="button"], [role="radio"], [role="checkbox"], [role="tab"], button, a { touch-action: manipulation; -webkit-user-select: none; user-select: none; transition: transform 160ms cubic-bezier(0.22, 1, 0.36, 1), opacity 160ms ease, background-color 180ms ease, border-color 180ms ease; }
/* 16px inputs: iOS Safari zooms the page on focus for anything smaller. */
input, textarea, select { font-size: 16px !important; caret-color: #92400E; box-sizing: border-box; min-width: 0; max-width: 100%; }
input:focus:not(:focus-visible), textarea:focus:not(:focus-visible) { outline: none; }
* { scrollbar-width: thin; scrollbar-color: #94A3B8 transparent; }
a { text-underline-offset: 3px; }
[data-typography="page"], [data-typography="section"], [role="heading"] { text-wrap: balance; }
[data-prose="true"] { text-wrap: pretty; overflow-wrap: anywhere; }
[data-testid="home-banner-track"] { scroll-snap-type: x mandatory; scroll-padding-left: 20px; }
[data-testid="store-banner-track"], [data-testid="store-shelf-track"] { scroll-snap-type: x proximity; scroll-padding-left: 0; }
[data-testid="home-banner-slide"], [data-testid="store-banner-slide"], [data-testid="store-shelf-item"] { scroll-snap-align: start; }
@media (hover: hover) {
  :is([role="button"], [role="tab"], [role="radio"]):not([aria-disabled="true"]):hover { filter: brightness(0.97); }
  [data-stake-card="true"] { transition: transform 220ms cubic-bezier(0.22, 1, 0.36, 1), border-color 200ms ease, box-shadow 220ms cubic-bezier(0.22, 1, 0.36, 1); }
  [data-stake-card="true"]:hover { transform: translateY(-3px); border-color: #B9B4A8 !important; box-shadow: 0 12px 28px rgba(23, 26, 33, 0.08); }
  [data-stake-tile="true"] { transition: transform 180ms cubic-bezier(0.22, 1, 0.36, 1), background-color 180ms ease, border-color 180ms ease; }
  [data-stake-tile="true"]:hover { transform: translateY(-1px); }
  [data-store-card="true"] { transition: transform 160ms cubic-bezier(0.16, 1, 0.3, 1), border-color 160ms ease, box-shadow 160ms cubic-bezier(0.16, 1, 0.3, 1); }
  [data-store-card="true"]:hover, [role="button"]:hover > [data-store-card="true"] { transform: translateY(-2px); border-color: #F59E0B !important; box-shadow: 0 10px 24px rgba(15, 23, 42, 0.07); }
  [data-wallet-action="true"] [data-action-well="true"] { transition: transform 150ms cubic-bezier(0.16, 1, 0.3, 1), background-color 150ms ease, border-color 150ms ease; }
  [data-wallet-action="true"]:hover [data-action-well="true"] { transform: translateY(-1px) scale(1.04); background-color: #FEF3C7 !important; border-color: #F59E0B !important; }
}
:is(button, [role="button"], [role="tab"], [role="radio"], [role="checkbox"]):not([aria-disabled="true"]):not(:disabled):active { transform: scale(0.985); filter: brightness(0.94); }
[aria-disabled="true"] { cursor: default; }
::selection { background: #FDE68A; color: #1F2937; }
:focus-visible { outline: 2px solid #B45309 !important; outline-offset: -3px; }
@media (forced-colors: active) { :focus-visible { outline-color: Highlight !important; } }
@keyframes tw-web-shimmer {
  0% { background-position: 200% 0; }
  100% { background-position: -200% 0; }
}
[data-testid="store-skeleton"] [data-testid^="skel-"], [data-tw-shimmer="light"] {
  background: linear-gradient(90deg, #ECEEF2 25%, #F8F9FB 50%, #ECEEF2 75%) !important;
  background-size: 200% 100% !important;
  opacity: 1 !important;
  animation: tw-web-shimmer 1.35s ease-in-out infinite;
}
[data-tw-shimmer="dark"] {
  background: linear-gradient(90deg, rgba(255,255,255,0.06) 25%, rgba(255,255,255,0.13) 50%, rgba(255,255,255,0.06) 75%) !important;
  background-size: 200% 100% !important;
  opacity: 1 !important;
  animation: tw-web-shimmer 1.35s ease-in-out infinite;
}
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation-duration: 0.01ms !important; animation-iteration-count: 1 !important; transition-duration: 0.01ms !important; scroll-behavior: auto !important; }
}
`;
