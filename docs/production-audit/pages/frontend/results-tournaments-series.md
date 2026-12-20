# Frontend Route Audit — Results, Analysis, Series & Tournaments (5 of 50)

**Files Covered:** `result/[attemptId].tsx`, `analysis.tsx`, `series/[slug].tsx`, `tournament/[slug]/index.tsx`, `tournament/[slug]/results.tsx`

| Route File | Lines | Live Check (`390px`) | Error/Loading | i18n | Findings |
|---|---|---|---|---|---|
| `apps/mobile/src/app/result/[attemptId].tsx` | 125 | Not live-visited (requires finished attempt) | `Loading` (no `ErrorState` import!) | `useTranslation` | Uses `DetailState` or custom error branch — verify 404/network recovery |
| `apps/mobile/src/app/analysis.tsx` | 113 | `/analysis` (`ready=true`, `h1=1`, `fcp=4864ms`) | `ErrorState` + `Loading` | `useTranslation` | `FE-007` (slow FCP `4.86s`) |
| `apps/mobile/src/app/series/[slug].tsx` | 1222 | `/series/ssc-cgl-quant-pack` (`ready=true`, `h1=1`, `sub44=3`, `fcp=2360ms`) | `DetailState` (`Loading`/`Error`) | `useTranslation` | `FE-012` (`"Try free sample (1 free sample)"` redundant + unverified `"Bilingual questions & solutions"` claim), `UX-001` (Twi overlaps sticky bar seam), `UX-010` (faint strikethrough MRP), `A11Y-002` (`#9CA3AF` coupon placeholder `2.54:1` at line `492`), `A11Y-006` (`sub44=3`), `FE-007` (`fcp=2.36s`) |
| `apps/mobile/src/app/tournament/[slug]/index.tsx` | 664 | `/tournament/ssc-cgl-weekend-war` (`ready=false`, `len=13`, `fcp=3840ms`) | `DetailState` | `useTranslation` | `FE-007` (`ready=false` after wait, only `"Test Wars"` header painted, `fcp=3.84s`), `A11Y-006` (`TournamentCard.tsx:413,482` `36–42px`) |
| `apps/mobile/src/app/tournament/[slug]/results.tsx` | 186 | `/tournament/ssc-cgl-weekend-war/results` (`ready=true`, `h1=1`, `fcp=4660ms`) | `DetailState` | `useTranslation` | `FE-007` (FCP `4.66s`) |

## Key Notes
- **`series/[slug].tsx`:** Screenshot `student-series_ssc_cgl_quant_pack-390.png` clearly confirms redundant `"Try free sample (1 free sample)"` (line `357`), `"Bilingual questions & solutions"` feature claim (verify against real Hindi question coverage per series), Twi overlapping the sticky checkout bar seam, and faint `#9CA3AF` coupon input placeholder (`2.54:1`).
- **`tournament/[slug]/index.tsx`:** Captured with `ready: false` (`textLen: 13`, `fcp: 3840ms`) — profile API latency on `/v1/tournaments/:slug` and ensure skeleton renders structured tournament metadata while fetching.
