# Frontend Route Audit — Exams, Practice & Mistakes Notebook (6 of 50)

**Files Covered:** `exams/[slug].tsx`, `exam/check.tsx`, `exam/[attemptId].tsx`, `practice/index.tsx`, `practice/session.tsx`, `mistakes.tsx`

| Route File | Lines | Live Check (`390px`) | Error/Loading | i18n | Findings |
|---|---|---|---|---|---|
| `apps/mobile/src/app/exams/[slug].tsx` | 203 | `/exams/ssc-cgl` (`ready=true`, `h1=1`, `sub44=9`, `fcp=356ms`) | `Loading` + empty | `useTranslation` | `UX-001` (Twi overlaps `"View all series ›"`), `UX-003` (flat opaque brown `accentGlow` in `ExamHubHeader.tsx:69,232`), `UX-006` (clipped right tab pill), `A11Y-006` (`sub44Targets: 9`), `FE-003` (`ExamPyqTab.tsx:165-166` `set-state-in-effect` + `immutability` declaration order) |
| `apps/mobile/src/app/exam/check.tsx` | 345 | Not live-visited (proctor flow) | Code review | Missing `useTranslation` (`i18n=0`) | `FE-011` (verify Hindi localization on camera/mic device check); audit LiveKit permissions & errors |
| `apps/mobile/src/app/exam/[attemptId].tsx` | 866 | Not live-visited (requires active attempt) | Custom sync | `useTranslation` | Ensure question timer/offline save/reconnect & `gestureEnabled: false` tested in E2E |
| `apps/mobile/src/app/practice/index.tsx` | 216 | `/practice` (`ready=true`, `h1=1`, `fcp=384ms`) | `ErrorState` + `Loading` | Partial (inline EN headings/CTAs) | `FE-006` (blank **`Subjects`** section when `data.subjects.length === 0`!), `FE-011` (inline EN `"Practice Hub"`, `"Subjects"`, `"Practise"`, `"Bookmarks & Vault"`), `UX-002` (`"JEE Advanc"` clip), `UX-007` (2-line wrapped quick buttons), `UX-011` |
| `apps/mobile/src/app/practice/session.tsx` | 574 | Not live-visited (requires started session) | `ErrorState` + `Loading` | `useTranslation` | Verify answer reveal, bookmarking, mistake sync, and LaTeX rendering in live run |
| `apps/mobile/src/app/mistakes.tsx` | 826 | `/mistakes` (`ready=true`, `h1=1`, `ul=1`, `fcp=348ms`) | `ErrorState` + `Loading` | `useTranslation` | `A11Y-003` (unlabeled `<TextInput>` search at line `348`!), `FE-013` (duplicate `"Needs revision"` / `"Needs Review"` chips + `"Browse chapters (1)"` on `0` entries), `UX-007` (2-line `"Mistakes Notebook"` title), `A11Y-006` (`clearBtn` `32×32`) |

## Key Notes
- **`exams/[slug].tsx`:** Screenshot `student-exams_ssc_cgl-390.png` confirms the muddy flat brown `accentGlow` disc behind header controls, Twi overlapping `"View all series ›"`, and 9 sub-44px controls. Also `ExamPyqTab.tsx:165-166` is the only lint error with an actual declaration-order hazard (`setPage` accessed before line 174 `useState`).
- **`practice/index.tsx`:** Screenshot `student-practice-390.png` confirms the completely blank `Subjects` area below `"Focus Areas"`. Note source says `"Practise"` (UK) vs `"Practice"` — standardize spelling + move into `i18n`.
- **`mistakes.tsx`:** Note source DB/API (`notebook.service.ts:788`) correctly spells `'All Mistakes'` (no typo in source). Confirmed bugs: unlabeled search input (`mistakes.tsx:348`), duplicate revision/review chips (`mistakes.tsx:379-400`), and `"Browse chapters (1)"` on 0 entries.
