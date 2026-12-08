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

## Overview

**Creative North Star: "The Mission Control Ledger"**

The Admin Console uses Impeccable **Operate** discipline: cool neutral surfaces (`#f6f7f9` light / `#0b1020` dark), deep slate ink (`#1f2937`), amber-500 (`#f59e0b`) strictly reserved for primary actions and active navigation indicators, and high-contrast semantic pills for incidents, fraud alerts, payments, and live status.

**Key Characteristics:**
- Fixed modular scale with `tabular-nums` alignment on all counters, currency (`₹`), latencies, and tables.
- Dual-theme CSS variable tokens (`:root` and `html[data-theme='dark']`) preserving WCAG AA contrast (`>= 4.5:1`).
- Border-defined card elevation at rest with crisp `48px` (`min-h-12`) / `44px` (`min-h-11`) hit targets.

## Colors

### Primary
- **Signal Amber** (`#f59e0b` / `#d97706` hover / `#b45309` focus): Primary CTA fills (paired with dark `#1f2937` ink), active tab borders, and focus rings.

### Neutral
- **Cool Slate Canvas** (`#f6f7f9` light / `#0b1020` dark): Main workspace background behind structured white (`#ffffff`) or deep navy (`#142039`) cards and tables.
- **Arena Ink & Muted Slate** (`#1f2937`, `#526174` light / `#f1f5f9`, `#b8c5d8` dark): Primary headings, form labels, table copy, and subtle separators (`#e5e7eb` / `#34445f`).

**The Restrained Signal Rule.** Reserve amber (`#f59e0b`) and saturated red/green/indigo pills for actionable buttons, status badges, and alerts—never paint full dashboard card backgrounds in saturated brand color.

## Typography

**Display & Body Font:** `Plus Jakarta Sans` (with `Noto Sans Devanagari` for bilingual previews, `ui-monospace` strictly for IDs, CIDRs, routes, fingerprints, and timestamps).

- **Display / Headline** (`700`, `1.25rem–1.5rem`, `line-height: 1.25–1.3`): Page titles and section headings.
- **Title** (`600`, `1rem`, `line-height: 1.4`): Panel and modal headings.
- **Body** (`400`, `0.875rem`, `line-height: 1.5`): Table rows, descriptions, and controls.
- **Label** (`600`, `0.75rem`, `line-height: 1.35`): Field labels, table column headers, and filter badges.

## Layout

Single responsive sidebar navigation shell (`#1f2937` / `#0b1530`) paired with horizontally scrollable `.data-table-scroll` tables on narrow viewports (`max-width: 639px` edge-to-edge bleed) and flexible `min-w-0` form grids (`8px`, `12px`, `16px`, `24px` spacing steps).

## Elevation & Depth

Surfaces rely cleanly on hairline borders (`1px solid #e5e7eb` light / `#34445f` dark) and subtle tonal alternation (`#ffffff` / `#f8fafc`); `.shadow-sm` is cleared in dark mode (`box-shadow: none`) so elevation comes cleanly from surface contrast.

**The Flat-Table Rule.** Data tables and cards rest flat with hairline borders so striped rows and status pills read without visual noise.

## Shapes

Controls, inputs, buttons, and cards use crisp `12px` corners (`rounded-xl`), paired with `8px` (`rounded-lg`) compact badges and full pills for toggle switches (`[role='switch']`).

## Components

### Buttons
- **Shape:** Gently rounded (`12px` radius, `min-h-12` standard / `min-h-11` small).
- **Primary:** Signal Amber (`#f59e0b`) fill, ink (`#1f2937`) bold text, `#d97706` hover, `2px` amber focus outline.
- **Secondary / Danger:** Crisp hairline white button (`#ffffff` + `#e5e7eb` border) and solid rose danger action (`#b91c1c` / `#e11d48`) for destructive or emergency actions.

### Inputs / Fields
- **Style:** `48px` (`min-h-12`) height, `#ffffff` fill (`#142039` dark), `#e5e7eb` border (`#34445f` dark), `12px` radius, paired with explicit `<label htmlFor>` bindings.
- **Focus:** `2px` `--tw-focus` (`#b45309` light / `#fbbf24` dark) outline at `3px` offset.

### Navigation & Tables
- Single-occurrence grouped sidebar navigation with keyboard-trapped mobile drawer (`Escape` + `Tab` wrap + `aria-modal="true"`) and striped `.data-table-scroll` containers.

## Do's and Don'ts

### Do:
- **Do** associate every `<input>`, `<select>`, and `<textarea>` with a `<label htmlFor>`, `<Field>`, or unique `aria-label`.
- **Do** apply `tabular-nums` to all numeric KPIs, rupees/coins, latencies, and conversion percentages.

### Don't:
- **Don't** render fake or fallback counts inside funnels, trends, or empty analytics tables.
- **Don't** omit reduced-motion overrides (`@media (prefers-reduced-motion: reduce)` clears `.tw-motion-*` animations).
