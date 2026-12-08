# Audit evidence ledger

## Coverage and evidence

- [AUDIT_INVENTORY.json](AUDIT_INVENTORY.json) contains the current working-tree baseline, measured lines, file hashes, modules, scope and status. Its saved Git status is NUL-delimited porcelain compressed in [audit/git-status.porcelain-v1-z.gz](audit/git-status.porcelain-v1-z.gz). The pre-existing dirty tree is part of the audit baseline.
- [AUDIT_PROGRESS.json](AUDIT_PROGRESS.json) merges the chronological range evidence. A source file is complete only if the ranges cover its entire measured content and the read-time hash matches. The merge script combines overlapping same-hash records. Historic inspection records are preserved under audit/legacy-progress.json and remain unverified.
- [Mobile and web Pet core](audit/pet/mobile.md), [student pages and controls](audit/pet/web.md), [API, database and worker](audit/pet/backend.md), and [admin Pet Studio and commerce](audit/pet/admin.md) carry exact source evidence, impacts, confidence and correction. See also the [API connection matrix](API_CONNECTION_MATRIX.md) and [previous findings verification](PREVIOUS_FINDINGS_VERIFICATION.md).

## Runtime evidence

| Check | Outcome and limit |
|---|---|
| Workspace TypeScript, shared/API emit, admin Vite production bundle and Expo web export | Passed. Commands and output in [typecheck](audit/checks/typecheck.log), [shared build](audit/checks/shared-build.log), [API build](audit/checks/api-build.log), [admin build](audit/checks/admin-build.log), [web export](audit/checks/web-export.log). Student fixture export points at loopback. These tests do not establish native binaries, running migrations, or container builds. |
| Whole API Jest suite | 50 suites, 340 tests passed. Unit and mocked-service coverage, see [API tests](audit/checks/api-tests.log). |
| Mobile API client fixture tests | Initial restricted runs could not start fixture loopback. Approved loopback rerun passed all 20 tests. See [loopback rerun](audit/checks/mobile-client-loopback.log). |
| Readiness route test | One pass, one failure. The textual enumeration assumes every root route except a fixed list belongs to the protected group, but the current invite route /join is public. The source and test differ. See [direct failure output](audit/checks/readiness-direct.log). |
| Existing Pet logic and asset checks | Behavior, position, intelligence and both asset tests passed. See [behavior](audit/checks/pet-behavior.log), [position](audit/checks/pet-position.log), [intelligence](audit/checks/pet-intelligence.log), [assets](audit/checks/pet-asset.log). Existing event-policy assertions use legacy ad and campaign IDs. |
| Original browser integration fixture | Restricted loopback failed. Approved 393-pixel journey reached Home tutorial, Escape dismissal, hide/recall and protected exam before the harness's outdated Studio tab selector failed. See [original log](audit/checks/pet-browser-loopback.log) and [captured evidence](audit/checks/pet-browser-original.json). |
| Current builds browser fixture | 393-pixel student Home, tutorial spotlight, Escape dismissal, hide/recall, Hindi menu, Arena and exam check. Exam overlay count was zero, one global companion overlay was observed after hide, and no visible unloaded sprite was counted at the sample. Admin at 1280 pixels opened the current simulator tab and sampled distinct frames from ten preview animations. Browser reported zero unhandled exceptions, and the unrecorded aria-expanded value prevents a conclusion about that attribute. Fresh build paths and current tab selectors are in the audit-only [fixture runner](audit/pet/browser-fixture.mjs). See [command log](audit/checks/pet-browser-current.log) and [browser evidence](audit/checks/pet-browser-current.json). It intercepted API requests with in-process fixtures and blocked external host resolution. |
| Actual schema runtime | Preference patch defaults and missing nested revenue defaults confirmed using installed Zod and current shared sources. See [backend runtime evidence](audit/pet/backend.md#local-runtime-checks). |
| Prisma schema syntax | Passed static Prisma validation with an inert local connection string. See [backend runtime evidence](audit/pet/backend.md#local-runtime-checks). |

## Deployment source finding

**DEP-01 · P1 · Source-verified, high confidence.** The local Vite build sees the full workspace, but the current Oracle image staging does not. Pet Studio imports mobile manifest and calibration and declares a frame import glob in apps/admin/src/pages/PetStudio.tsx:50–55,320. deploy/oracle/Dockerfile:12–17 copies only the mobile package manifest, and :20–29 builds admin after copying shared, API and admin trees only. deploy/oracle/vm.sh:14–17 rsyncs only that same mobile manifest. Both the distribution and image build are missing required source assets. Include the Pet asset directory in both stages or relocate one shared asset package to a consistently distributed path. Verify with a clean image build and no deploy. The static result applies to the checked-in release path, with deployed images and production state outside this audit.

The desktop browser export is a distinct student output. deploy/oracle/Caddyfile:24–33,56–62 routes API/public bridge paths to the API and all remaining paths to the admin SPA. This repository configuration alone does not establish a deployed student web origin.

## Source changes observed between passes

The baseline inventory and status immediately preceding the concurrent edits are archived under audit/snapshots. The refreshed inventory covers the current working tree at the same Git commit, including new Pet registry, scroll and migration files. Changed hashes reopen previous records. Earlier run logs apply to the pre-edit snapshot until rerun.

**REDESIGN-01 · P2 · Source-verified, high confidence.** The new route registry in packages/shared/src/pet-registry.ts:27–653 assigns route modes, themes, AI page keys and anchors, including quiet help on checkout, receipt and duel play. The runtime still uses its own page mapping, theme and blocking in apps/mobile/src/pet/PetProvider.tsx:167–174,413,449–454 and packages/shared/src/pet.ts:1698–1701. The new scroll module also has no runtime caller in the current source; apps/mobile/src/pet/anchors.tsx:81–151 continues to use its existing measurement and scroll paths. The new capabilities are defined, while runtime behavior remains governed by the existing route and scroll paths. Wire one shared route policy into both client and server dispatch, and use anchor ownership to find the active native scroll container.

The current change to the default wallet guide anchor to coins.title resolves the missing anchor claim for that exact default. The visible Header supplies the same ID. A stored published tutorial can retain its earlier value until updated. See packages/shared/src/pet.ts:2359 and apps/mobile/src/app/wallet/guide.tsx:33.
