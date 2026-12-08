---
name: Testwise Student App
description: Daylight exam-preparation workspace paired with deep navy Arena surfaces and high-contrast amber primary actions across web and mobile.
colors:
  primary: "#f59e0b"
  primary-dark: "#d97706"
  primary-focus: "#b45309"
  action-text: "#92400e"
  ink: "#1f2937"
  canvas-light: "#ffffff"
  surface-alt-light: "#f6f7f9"
  border-light: "#e5e7eb"
  muted-light: "#6b7280"
  deal-surface: "#fffdf7"
  deal-tint: "#fffbeb"
  deal-border: "#fde68a"
  arena-bg: "#050a1a"
  arena-surface: "#0f1b3d"
  arena-surface-alt: "#16244d"
  success: "#10b981"
  success-text: "#047857"
  info: "#3b82f6"
  violet: "#8b5cf6"
  danger: "#ef4444"
  danger-text: "#b91c1c"
typography:
  display:
    fontFamily: "Plus Jakarta Sans, Noto Sans Devanagari, sans-serif"
    fontSize: "28px"
    fontWeight: 800
    lineHeight: 1.25
  headline:
    fontFamily: "Plus Jakarta Sans, Noto Sans Devanagari, sans-serif"
    fontSize: "18px"
    fontWeight: 700
    lineHeight: 1.35
  title:
    fontFamily: "Plus Jakarta Sans, Noto Sans Devanagari, sans-serif"
    fontSize: "16px"
    fontWeight: 700
    lineHeight: 1.4
  body:
    fontFamily: "Plus Jakarta Sans, Noto Sans Devanagari, sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.55
  label:
    fontFamily: "Plus Jakarta Sans, Noto Sans Devanagari, sans-serif"
    fontSize: "13px"
    fontWeight: 600
    lineHeight: 1.4
rounded:
  sm: "10px"
  md: "16px"
  lg: "24px"
  xl: "32px"
  pill: "999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "20px"
  xxl: "28px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    padding: "12px 20px"
    height: "48px"
  store-card:
    backgroundColor: "{colors.canvas-light}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "16px"
  deal-card:
    backgroundColor: "{colors.deal-surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: "16px"
  arena-card:
    backgroundColor: "{colors.arena-surface}"
    textColor: "{colors.canvas-light}"
    rounded: "{rounded.md}"
    padding: "16px"
---

# Design System: Testwise Student App

## Overview

**Creative North Star: "Focused Daylight Desk & Floodlit Arena"**

Testwise splits cleanly across two purposeful visual modes: a clean daylight paper palette (`#ffffff` / `#f6f7f9`) with hairline `#e5e7eb` borders for sustained practice, reading, and marketplace browsing, and a deep navy Arena mode (`#050a1a` / `#0f1b3d`) reserved strictly for live contests, 1v1 quiz battles, coin duels, and leaderboards.

**Key Characteristics:**
- High-contrast amber primary CTAs (`#f59e0b` fill with dark `#1f2937` ink; `#92400e` link ink on light cards).
- Language-aware Devanagari and Latin font pairing (`Plus Jakarta Sans` + `Noto Sans Devanagari`) with expanded `1.6` line height for Hindi.
- Minimum `48px` touch targets across web and mobile viewports (`WEB_MAX_WIDTH: 1180px`).

## Colors

### Primary
- **Coin Gold (`#f59e0b` / `#d97706`)**: Primary CTAs, Coin emblems, active highlights, and Pet spotlight accents.

### Secondary
- **Verification Green (`#10b981` / `#047857` text)**, **Arena Blue (`#3b82f6`)**, **Pathway Violet (`#8b5cf6`)**, and **Alert Red (`#ef4444` / `#b91c1c` text)**: Semantic indicators for mastery, enrollments, rankings, and coin shortfalls.

### Neutral
- **Daylight Paper (`#ffffff`, `#f6f7f9`, `#e5e7eb`, `#1f2937`, `#6b7280`)** and **Warm Offer Tints (`#fffdf7`, `#fffbeb`, `#fde68a`)**.
- **Arena Navy (`#050a1a` bg, `#0f1b3d` surface, `#16244d` elevated surface)**.

**The Dual-World Mode Rule.** Daylight surfaces govern studying, store discovery, and results; deep Arena navy (`#050a1a`) appears strictly on competitive/onboarding routes so learners immediately feel context shifts.

## Typography

**Display & Body Font:** `Plus Jakarta Sans` (`fonts.hindi` / `fonts.hindiBold` `Noto Sans Devanagari` for `hi` locale).

- **Display (`28px`, ExtraBold `800`, `1.25`)**: Page titles and primary summaries.
- **Headline (`18px`, Bold `700`, `1.35`)**: Section headers and store shelf headings.
- **Title (`16px`, Bold `700`, `1.4`)**: Series card titles and modal headings.
- **Body (`16px`, Regular `400`, `1.55`)**: Reading passages, explanations, and descriptions (`maxWidth: 640px` prose).
- **Label (`13px`, SemiBold `600`, `1.4`)**: Filter pills, badges, and compact metadata.

## Layout

Responsive desktop sidebar rail + `1180px` max content container (`WebShell.tsx`) collapsing cleanly into bottom tabs (`nav.bar`) on mobile viewports (`< 768px`), preserving safe horizontal margins and zero horizontal page overflow.

## Elevation & Depth

Cards rely on clean hairline borders (`1px solid #e5e7eb` light, `rgba(255,255,255,0.08)` arena) and warm tint fills (`#fffdf7`) rather than heavy blur shadows.

## Shapes

Modular radii (`10px` controls, `16px` cards, `24px` bottom sheets, `32px` hero panels, `999px` pill CTAs and chips).

## Components

### Buttons & Chips
- Primary buttons use `48px` minimum hit targets, `999px` pill or `10px` radii, and `#1f2937` text on `#f59e0b`.
- Store Series Cards (`standard`, `compact`, `horizontal`, `featured`, `deal`) render `imageUrl` covers or geometric fallbacks with sibling `<Pressable>` bookmark targets.

### Navigation & Popovers
- Companion Pet Bubble (`PetBubble`) uses surface-aware light (`#ffffff`) or Arena navy (`#0f1b3d`) styling with concise contextual recommendations and guided spotlights (`PetAnchor`).

## Do's and Don'ts

### Do:
- **Do** enforce truthful ratings (`reviewCount > 0`), real discounts (`mrpPaise > pricePaise`), and real authoritatively fetched balances/eligibility.
- **Do** preserve `48px` minimum hit targets and sibling non-nested interactive controls on React Native Web.

### Don't:
- **Don't** invent placeholder star ratings, fake countdowns, or unverified balance/reward claims.
- **Don't** mutate wallet balances or spend coins without explicit student confirmation.
