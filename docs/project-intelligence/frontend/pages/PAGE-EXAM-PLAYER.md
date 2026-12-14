# Exam Instructions & Player Page (`exam/[attemptId].tsx`)

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (`apps/admin/*`, `apps/api/prisma/*`, `apps/api/src/*`, `package.json`, `packages/shared/src/*` modified/untracked; `apps/mobile/` clean relative to `HEAD`)

## 1. Scope & Investigation Methodology

Documents `apps/mobile/src/app/exam/[attemptId].tsx` (849 lines), covering `ExamPlayer`, `Instructions`, `Player`, offline answer persistence, background integrity telemetry, and native/web runtime proctoring hooks (`useProctoring.ts` & `useProctoring.web.ts`).

### Source Files Inspected

| File | Total Lines | Inspected Line Ranges |
| :--- | ---: | :--- |
| `apps/mobile/src/app/exam/[attemptId].tsx` | 849 | 1–849 |
| `apps/mobile/src/lib/proctor/useProctoring.ts` | 354 | 1–354 |
| `apps/mobile/src/lib/proctor/useProctoring.web.ts` | 364 | 1–364 |
| `apps/mobile/src/lib/proctor/flags.ts` | 30 | 1–30 |
| `apps/mobile/src/lib/proctor/identity.ts` | 24 | 1–24 |
| `apps/mobile/src/lib/math.ts` | 42 | 1–42 |

---

## 2. Page Identity

- **Name:** `ExamPlayer` (delegates to `Instructions` when `!paper.begun`, then `Player` when `paper.begun`)
- **Route:** `/exam/[attemptId]`
- **Source File:** `apps/mobile/src/app/exam/[attemptId].tsx:1-849`
- **Parent Layout:** `SessionStack` (`_layout.tsx:176`, inside `STUDENT_ROUTES`; `gestureEnabled: false`, `animation: fade`)
- **Entry Points:** `TestCard.tsx:29`, `TournamentActions.tsx:44`, `exam/check.tsx:245`, Home `ContinueCard` (`home.tsx:468`), or push reminder link (`/exam/${attemptId}`).
- **Redirect Guard (`[attemptId].tsx:98-102`):** If `GET /v1/attempts/${attemptId}` returns `status !== 'IN_PROGRESS'`, immediately calls `router.replace('/result/' + attemptId)`.
- **Pet Integration:** None (`usePetPage` is intentionally absent on exam screens).

---

## 3. Sub-Screen 1: `Instructions` (`!paper.begun`, `[attemptId].tsx:122-235`)

### 3.1 Visual Structure (Rendering Order)
1. Test title (`formatMath` applied, `[attemptId].tsx:183`).
2. 3-card metrics bar: Questions count, Total marks, Time limit (`[attemptId].tsx:184-192`).
3. Blue `"Timer has NOT started"` callout (`[attemptId].tsx:193-196`).
4. Multi-section subtitle (`paper.sections.length > 1`, `[attemptId].tsx:197`).
5. Amber `"Test rules"` checklist card (`[attemptId].tsx:198-206`).
6. Optional syllabus/test instructions body (`paper.instructionsEn || instructionsHi`, `[attemptId].tsx:207-212`).
7. Palette status legend (`Answered`, `Not answered`, `Marked`, `Not visited`, `[attemptId].tsx:213-217`).
8. Conditional `<LangToggle />` (`EN` / `हि`) shown when `paper.allowLanguageSwitch === true` (`[attemptId].tsx:218`).
9. Bottom footer (`[attemptId].tsx:220-232`): Privacy notes (non-proctored camera/screenshot/mic notices), optional red `problem` banner with `"Open settings"` link (`Linking.openSettings()`), primary `"Start test"` button, and `"Not now"` link (calls `disconnectLive()` and `router.back()`).

### 3.2 Start Flow & Known Defect (`FE-004`)
- Tapping `"Start test"` (`start()`, `[attemptId].tsx:144-178`):
  1. If `!proctored && integrity?.cameraPreviewEnabled`: checks/requests camera permission, posts `CAMERA_PERMISSION` integrity event, blocks start with settings hint if denied.
  2. If `!proctored && integrity?.microphoneLevelMonitoringEnabled`: requests recording permission, posts `MIC_PERMISSION` event, blocks if denied.
  3. Posts `POST /v1/attempts/${attemptId}/begin` -> invokes `onBegun(started, mic, lang)` (`409 Conflict` redirects to `/result/${attemptId}`).
- **Confirmed Bug (`FE-004`, `[attemptId].tsx:117, 253, 270`):**
  - `Instructions` passes selected `lang` to `setStartLang(lang)` (`line 117`).
  - `Player` receives `startLang`, **ignores it** in `useState<'EN' | 'HI'>(paper.language)` (`line 253`), and uses `startLang != null && startLang !== paper.language` only to flag `langDirty.current` (`line 270`). If the student switched `EN -> HI` on Instructions, `Player` mounts still showing `EN` (`paper.language`) and then syncs `'EN'` back on first `flush()`!

---

## 4. Sub-Screen 2: `Player` (`paper.begun === true`, `[attemptId].tsx:237-800`)

### 4.1 Complete Visual Structure (Rendering Order)
1. **Top Bar (`[attemptId].tsx:592-603`):**
   - Left `X` close button (`48x48`, opens `confirmExit` dialog).
   - Center paper title + active section title (`palette.green`, `numberOfLines={1}`).
   - Conditional `<LangToggle compact />` (`paper.allowLanguageSwitch`, immediately calls `flush()` with `language`).
   - Countdown Timer Pill (`mm:ss` synced with server clock via `offset = serverNow - Date.now()`; turns red `#FEE2E2` when `remaining < 300s`).
2. **Dynamic Status Strips (`[attemptId].tsx:605-633`):**
   - Offline amber bar (`offline === true`: `"Offline — answers are saved on this phone and will sync."`).
   - Live proctoring red bar (`proctoring.live === true`: red dot + `"LIVE proctoring: your camera and microphone are visible to a proctor."`).
   - Floating Top-Right Camera Preview (`[attemptId].tsx:634-640`, native only when `(cameraPreviewEnabled || proctorCamera) && !proctoring.live && phase === 'test'`): `88x116` `CameraView` (`facing="front"`) with `"CAMERA ON"` badge. *(On web, `useProctoring.web.ts:163-175` injects a fixed bottom-right DOM `<video>` preview element instead.)*
3. **Horizontal Quick-Jump Question Strip (`[attemptId].tsx:642-651`):** Scrollable `48x48` number buttons colored by status (`answered` green, `marked`/`markedAnswered` violet, `notAnswered` pink/red, `notVisited` gray, amber border on active index).
4. **Main Question Body (`ScrollView`, `[attemptId].tsx:653-717`):**
   - Question header: `"Question N of T"` + `"+plus / -minus"`.
   - Question text (`formatMath(L(textEn, textHi))`) + optional single `q.imageUrl`.
   - **Content Gap (`FE-002`):** Does **not** render `contentBlocks`, `passage`, `answerSpec`, or rich blocks introduced in `packages/shared/src/types-m3.ts:25-60`!
   - Answer input:
     - `NUMERIC`: Numeric `TextInput` filtering `[^0-9.\-]` (commits `null` for `''`, `'-'`, `'.'`).
     - `MCQ_SINGLE` / `MCQ_MULTI`: Option cards (`A..F` pill + `formatMath` label + checkbox icon for `MCQ_MULTI`). Tapping `MCQ_SINGLE` toggles or deselects; tapping `MCQ_MULTI` adds/removes label.
   - Question tools row: `"Mark for review"` / `"Unmark"` toggle (`bookmark`) + `"Clear"` button (shown only when `selectedLabels.length > 0 || numericValue != null`).
5. **Bottom Footer (`[attemptId].tsx:719-737`):**
   - `"Previous"` button (disabled at `index === 0`).
   - Palette drawer grid icon (`grid-outline`, opens `showPalette` modal).
   - Center primary CTA: `"Save & next"` (green, advances `index + 1` & saves) on questions `0..N-2`, or `"Submit"` on last question `N-1`.
   - Right amber `"Submit"` shortcut (hidden on last question where center CTA is `"Submit"`).

### 4.2 Modals & Blocking Overlays
1. **`proctoring.streamIssue` Modal (`[attemptId].tsx:615-633`):** Un-dismissable black modal if LiveKit camera/mic/screen/connection drops during live-proctored tests; button `"Resume"` calls `proctoring.resumeStream()`.
2. **Question Palette Modal (`showPalette`, `[attemptId].tsx:739-763`):** Bottom sheet listing status counts, section groupings, and `48x48` question grid buttons.
3. **Confirm Submit Modal (`confirmSubmit`, `[attemptId].tsx:765-774`):** Displays `{answered}`, `{marked}`, `{left}` summary + `"Submit now"` + `"Keep going"`.
4. **Confirm Exit Modal (`confirmExit`, `[attemptId].tsx:776-786`):** Triggered by header `X`, hardware Back, or navigation `beforeRemove` (`[attemptId].tsx:561-569`). Shows `"Continue test"` and `"Submit & exit"`.
5. **Integrity / Proctor Notice Modal (`NoticeModal`, `[attemptId].tsx:58-73, 788`):** Displays `proctor:warning` alerts, app-background warnings with remaining leave allowance, or submit errors.
6. **Submitting Overlay (`phase === 'submitting'`, `[attemptId].tsx:790-797`):** Fullscreen blocker displaying spinner + `autoSubmit ? "Time's up! Submitting your answers…" : "Submitting…"`.

---

## 5. Offline Sync, Auto-Submit & Dual Integrity/Proctoring Engines

- **Offline Persistence (`[attemptId].tsx:379-401`):** Every answer mutation marks `dirty.current` and persists pending dirty answers to `storage` under `answers:${attemptId}`, restored on mount.
- **Autosave (`[attemptId].tsx:515-529`):** Jittered timer (`autosaveIntervalSeconds * (0.85..1.15)`) calls `PUT /v1/attempts/${attemptId}/answers` (`idempotent: true` -> auto-retries 2x on transient failure). `409 Conflict` jumps directly to `/result/${attemptId}`.
- **Countdown Auto-Submit (`[attemptId].tsx:503-513`):** Server-offset clock checks every 500ms; once `remaining === 0`, runs `submit(true)` once via `POST /v1/attempts/${attemptId}/submit`, removes local draft, invalidates all React Query caches, refreshes `/v1/me` user XP, and routes to `/result/${attemptId}?auto=1` (note: `result/[attemptId].tsx` ignores `auto`, see `FE-005`).
- **Standard vs Proctored Mode Split (`[attemptId].tsx:279-286`):**
  - When `paper.proctor === null`: `exam.integrity` settings handle `APP_BACKGROUND`/`APP_FOREGROUND` events, optional 5-minute background reminder via `scheduleLocal()`, `ScreenCapture.preventScreenCaptureAsync` + screenshot listener, optional local `CameraView` preview, and `useAudioRecorder` RMS noise flagging (`BACKGROUND_NOISE`).
  - When `paper.proctor !== null`: `useProctoring` (`useProctoring.ts` on native; `useProctoring.web.ts` on web) takes ownership over secure surfaces, Socket.IO `/proctor` heartbeats, device integrity / MediaPipe / ML Kit face & phone detection, speech recognition / WebAudio RMS monitoring, LiveKit streaming, periodic re-attestation, and server-triggered `proctor:terminated`.

- **Status:** `IMPLEMENTED_SOURCE_VERIFIED` (`Confidence: HIGH`)
