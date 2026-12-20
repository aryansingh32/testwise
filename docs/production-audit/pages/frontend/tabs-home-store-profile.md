# Frontend Route Audit — Home, Store & Profile Tabs (4 of 50)

**Files Covered:** `(tabs)/_layout.tsx`, `(tabs)/home.tsx`, `(tabs)/store.tsx`, `(tabs)/profile.tsx`

| Route File | Lines | Live Checks (`320–1920px`) | Error/Loading | i18n | Findings |
|---|---|---|---|---|---|
| `apps/mobile/src/app/(tabs)/_layout.tsx` | 59 | Indirect (all tab routes) | N/A | `useTranslation` | `A11Y-002` (stale `#9CA3AF` inactive tint at line 35, overridden by `AnimatedTabBar.tsx:17`) |
| `apps/mobile/src/app/(tabs)/home.tsx` | 1304 | `/home`: `390px` `ready=false` (`503 /v1/me`); `320/768/1024/1440/1920` `ready=true`, `tiny=3`, `sub44=12` | `ErrorState` + `Loading` | `useTranslation` | `FE-002` (503 splash hang), `UX-001` (Twi overlaps guide card), `UX-002` (`"Tes..."`, `"Top ..."`, `"Red..."` at `320px`), `UX-004` (purple `9px` `"+25"` badge), `A11Y-005`, `A11Y-006` |
| `apps/mobile/src/app/(tabs)/store.tsx` | 913 | `/store`: `390px` `h1=0`, `len=45` (skeleton); `320px` `sub44=25`; `768–1920` `sub44=29` | `StoreSkeleton` + `ErrorState` | `useTranslation` | `UX-005` (flat static gray skeleton, no header/`aria-busy`), `UX-006` (hard-cut carousel), `UX-008` (pet spotlight over header), `UX-010` (double `"Free sample"` + faint MRP), `FE-019`, `A11Y-004`, `A11Y-006`, `A11Y-008` |
| `apps/mobile/src/app/(tabs)/profile.tsx` | 577 | `/profile@390`: `ready=true`, `h1=1`, `sub44=3`, `fcp=632ms` | Missing wallet error/loading state | `useTranslation` | `FE-005` (shows **`0 Coins`** while wallet unloaded!), `A11Y-002` (`#EF4444` danger text `3.76:1`), `A11Y-006` (`wBtn` `minHeight: 40`), `UX-004` (violet Refer btn) |

## Key Notes
- **`home.tsx`:** Strong desktop composition (`student-home-1440.png`), zero horizontal overflow even at `320px`, clean Ionicons. Primary fixes: cold `/v1/me` `503` recovery (`_layout.tsx` / `SessionProvider`), `320px` header/button truncation (`HomeWalletCard.tsx:118-137`), off-system purple `"+25"` badge (`HomeWalletCard.tsx:320-335`), and 3 tiny `<24px` targets (`A11Y-005`).
- **`store.tsx`:** Keep `MarketplaceHeader` (`<h1>Store</h1>`) mounted during `StoreSkeleton`, add pulse shimmer + `accessibilityRole="progressbar"`, resolve 25–29 sub-44px hit targets, and simplify paid card pricing badges (`student-store-1440.png`).
- **`profile.tsx`:** Line 112 (`walletQ.data?.wallet.available ?? 0`) shows **`0 Coins`** instead of `'—'` / skeleton (`student-profile-390.png`) even though `testsTaken` on line 194 correctly uses `'—'`.
