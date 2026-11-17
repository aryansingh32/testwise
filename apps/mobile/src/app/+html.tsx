import { ScrollViewStyleReset } from 'expo-router/html';
import type { PropsWithChildren } from 'react';

/**
 * Web-only HTML document (static `single` output). Sets the mobile viewport, PWA/"Add to Home Screen" meta,
 * and a few global rules that make the app feel native in a phone browser.
 */
export default function Root({ children }: PropsWithChildren) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        {/* viewport-fit=cover lets the app draw under notches; safe-area insets are applied by SafeAreaView. */}
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content" />
        <meta name="theme-color" content="#0B1530" />
        <meta name="color-scheme" content="light dark" />
        <meta name="description" content="Testwise: tests, duels and tournaments for school and competitive exam students." />
        <meta name="application-name" content="Testwise" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-title" content="Testwise" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        <meta name="format-detection" content="telephone=no" />
        <link rel="manifest" href="/manifest.webmanifest" />
        <link rel="icon" href="/favicon-192.png" />
        <link rel="apple-touch-icon" href="/icon-512.png" />
        <ScrollViewStyleReset />
        <style dangerouslySetInnerHTML={{ __html: GLOBAL_CSS }} />
      </head>
      <body>{children}</body>
    </html>
  );
}

const GLOBAL_CSS = `
html, body { height: 100%; background: #0B1530; }
body { overscroll-behavior-y: none; -webkit-text-size-adjust: 100%; -webkit-tap-highlight-color: transparent; }
#root { display: flex; height: 100%; min-height: 100dvh; }
/* Stop double-tap zoom delay and accidental text selection on buttons. */
[role="button"], [role="radio"], [role="checkbox"], [role="tab"], button, a { touch-action: manipulation; -webkit-user-select: none; user-select: none; }
/* 16px inputs: iOS Safari zooms the page on focus for anything smaller. */
input, textarea, select { font-size: 16px !important; }
:focus-visible { outline: 2px solid #F59E0B; outline-offset: 2px; }
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation-duration: 0.01ms !important; animation-iteration-count: 1 !important; transition-duration: 0.01ms !important; scroll-behavior: auto !important; }
}
`;
