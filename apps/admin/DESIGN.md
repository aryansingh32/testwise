---
name: Testwise Admin Console
description: Operate-mode visual design system for Testwise internal operations, telemetry, security, commerce, and Pet Studio consoles.
colors:
  primary: "#f59e0b"
  primary-hover: "#d97706"
  primary-focus: "#b45309"
  arena-navy: "#0b1530"
  canvas-light: "#f6f7f9"
  surface-light: "#ffffff"
  surface-alt-light: "#f8fafc"
  border-light: "#e5e7eb"
  ink: "#1f2937"
  muted-light: "#526174"
  canvas-dark: "#0b1020"
  surface-dark: "#142039"
  surface-alt-dark: "#1b2a45"
  border-dark: "#34445f"
  foreground-dark: "#f1f5f9"
  muted-dark: "#b8c5d8"
  success-text: "#047857"
  danger-text: "#b91c1c"
typography:
  display:
    fontFamily: "Plus Jakarta Sans, Noto Sans Devanagari, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 700
    lineHeight: 1.25
  headline:
    fontFamily: "Plus Jakarta Sans, Noto Sans Devanagari, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 700
    lineHeight: 1.3
  title:
    fontFamily: "Plus Jakarta Sans, Noto Sans Devanagari, sans-serif"
    fontSize: "1rem"
    fontWeight: 600
    lineHeight: 1.4
  body:
    fontFamily: "Plus Jakarta Sans, Noto Sans Devanagari, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Plus Jakarta Sans, Noto Sans Devanagari, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 600
    lineHeight: 1.35
rounded:
  md: "8px"
  xl: "12px"
spacing:
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.ink}"
    rounded: "{rounded.xl}"
    padding: "8px 16px"
    height: "48px"
  button-secondary:
    backgroundColor: "{colors.surface-light}"
    textColor: "{colors.ink}"
    rounded: "{rounded.xl}"
    padding: "8px 16px"
    height: "48px"
  button-danger:
    backgroundColor: "{colors.danger-text}"
    textColor: "{colors.surface-light}"
    rounded: "{rounded.xl}"
    padding: "8px 16px"
    height: "48px"
  input-field:
    backgroundColor: "{colors.surface-light}"
    textColor: "{colors.ink}"
    rounded: "{rounded.xl}"
    padding: "8px 12px"
    height: "48px"
  data-card:
    backgroundColor: "{colors.surface-light}"
    textColor: "{colors.ink}"
    rounded: "{rounded.xl}"
    padding: "16px"
---

# Design System: Testwise Admin Console

<!-- impeccable:design-map -->
Name: Testwise Admin Console
Colors: primary: primary #f59e0b; neutral: arena-navy #0b1530; neutral: canvas-light #f6f7f9
Fonts: Plus Jakarta Sans (display, headline, title, body, label)
Spacing: sm 8px, md 12px, lg 16px, xl 24px
Radius: md 8px, xl 12px
North Star: "The Mission Control Ledger"
Rules:
- The Restrained Signal Rule. Reserve amber (`#f59e0b`) and saturated red/green/indigo pills for actionable buttons, status badges, and alerts—never paint full dashboard card backgrounds in saturated brand color.
- The Flat-Table Rule. Data tables and cards rest flat with hairline borders so striped rows and status pills read without visual noise.
Don't:
- Don't render fake or fallback counts inside funnels, trends, or empty analytics tables.
- Don't omit reduced-motion overrides (`@media (prefers-reduced-motion: reduce)` clears `.tw-motion-*` animations).
Do:
- Do associate every `<input>`, `<select>`, and `<textarea>` with a `<label htmlFor>`, `<Field>`, or unique `aria-label`.
- Do apply `tabular-nums` to all numeric KPIs, rupees/coins, latencies, and conversion percentages.
Full: .impeccable/design-full.md (read a section when you need its detail)
