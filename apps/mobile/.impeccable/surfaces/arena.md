# Surface Brief: Compete (`/arena`)

## Scope and Visitor Mode
- **Route**: `/arena` (Tab 2, retaining `/arena` internally with backward-compatible query params `tab=tournaments|duels|coin|leagues` and aliases `quiz_battle|stake_duel|test_wars|leaderboard`).
- **Mode**: **Operate** (authenticated competitive learning lobby). Scanability, authoritative state, 48px touch targets, and immediate battle launch outrank decorative flair.
- **Audience**: Indian school students (Classes 6–12) and competitive exam aspirants (SSC, JEE, NEET, Banking, UPSC, etc.) on 320px–1440px viewports in English and Hindi.

## Direction contract
- **THESIS**: A crisp, focused multiplayer competitive study lobby where the student sees their active syllabus target, starts a fair Quiz Battle in one tap, switches effortlessly across Quiz Battle, Stake Duel, Test Wars, and Leaderboard, and turns every completed battle into targeted mistake review and practice—refusing cluttered stat-wall dashboards and generic rounded card soup.
- **OWN-WORLD**: Preserves Testwise's Floodlit Arena palette (`#050a1a` ground, `#0f1b3d` surface, `#16244d` elevated surface, `rgba(255,255,255,0.08)` hairline borders, `#f59e0b` Coin Gold primary action with `#1f2937` dark ink, `#34d399` victory, `#f87171` defeat/live, `Plus Jakarta Sans` + `Noto Sans Devanagari`, tabular numerals, 48px controls, `WebShell` 1180px max width).
- **STORY**: Arrive -> confirm Coin balance, Division/Rating, and Streak -> see current Exam/Subject/Topic configuration -> tap Find a battle (or Resume battle) or adjust Taxonomy via a structured search/drill-down sheet -> explore Stake Duels, Test Wars, Leaderboards, Daily Challenge, and My Activity.
- **FIRST VIEWPORT**: Compact top bar (`Compete`, Coin pill + top-up shortcut, Twi Help), inline Division/Rating + Streak strip, dominant **Play Now** command panel with one amber `Find a battle` primary CTA, compact 4-chip Taxonomy selector (`Exam · Subject · Chapter · Topic`), and 4-mode switcher (`Quiz Battle · Stake Duel · Test Wars · Leaderboard`). On desktop (`>=1024px`), two-column lobby (main play/modes left, rating/activity/daily challenge/featured war sticky rail right).
- **FORM**: Dual-column Floodlit Arena Lobby (established world extension; `seed: none (pinned)` — "preserving Testwise's existing identity" and "Dual-World Mode Rule: deep Arena navy `#050a1a` on competitive routes").
- **FINISH**: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance.
