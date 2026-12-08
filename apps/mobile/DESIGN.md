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

<!-- impeccable:design-map -->
Name: Testwise Student App
Colors: primary: primary #f59e0b; neutral: arena-bg #050a1a; neutral: canvas-light #ffffff
Fonts: Plus Jakarta Sans (display, headline, title, body, label)
Spacing: xs 4px, sm 8px, md 12px, lg 16px, xl 20px, xxl 28px
Radius: sm 10px, md 16px, lg 24px, xl 32px, pill 999px
North Star: "Focused Daylight Desk & Floodlit Arena"
Rules:
- The Dual-World Mode Rule. Daylight surfaces govern studying, store discovery, and results; deep Arena navy (`#050a1a`) appears strictly on competitive/onboarding routes so learners immediately feel context shifts.
Don't:
- Don't invent placeholder star ratings, fake countdowns, or unverified balance/reward claims.
- Don't mutate wallet balances or spend coins without explicit student confirmation.
Do:
- Do enforce truthful ratings (`reviewCount > 0`), real discounts (`mrpPaise > pricePaise`), and real authoritatively fetched balances/eligibility.
- Do preserve `48px` minimum hit targets and sibling non-nested interactive controls on React Native Web.
Full: .impeccable/design-full.md (read a section when you need its detail)
