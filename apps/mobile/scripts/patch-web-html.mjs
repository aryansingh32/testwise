#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const mobileRoot = resolve(__dirname, '..');
const targetArg = process.argv[2];
const htmlPath = resolve(mobileRoot, targetArg || 'dist/index.html');
const webThemePath = resolve(mobileRoot, 'src/theme/web.ts');

const webTs = readFileSync(webThemePath, 'utf8');
const cssMatch = webTs.match(/export const GLOBAL_CSS = `([\s\S]*?)`;/);
const globalCss = cssMatch ? cssMatch[1].trim() : '';

let html = readFileSync(htmlPath, 'utf8');

if (!html.includes('name="theme-color"')) {
  html = html.replace(
    '</title>',
    '</title>\n  <meta name="theme-color" content="#171A21" />\n  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content" />',
  );
}

// Replace stock white body styles or append Testwise boot + global CSS so pre-hydration paint never flashes white.
html = html.replace(/\s*<style id="tw-boot-css">[\s\S]*?<\/style>/g, '');
const styleTag = `\n  <style id="tw-boot-css">\n${globalCss}\n  </style>`;
if (html.includes('</head>')) {
  html = html.replace('</head>', `${styleTag}\n</head>`);
}

writeFileSync(htmlPath, html, 'utf8');
console.log(`Patched ${htmlPath} with #171A21 full-height boot shell CSS.`);
