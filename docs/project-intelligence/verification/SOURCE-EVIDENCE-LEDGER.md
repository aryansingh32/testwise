# Source Evidence Ledger & Baseline Integrity Reference

- **Title:** Reproducible Repository Baseline, File Hash Ledger & Inspection Coverage Methodology
- **Investigation date:** 2026-12-11 / 2026-12-12
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (`31` modified tracked files + untracked Question Bank v5 / Admin / Practice files; zero existing application files modified by audit)
- **Status:** `IMPLEMENTED_AND_RUNTIME_VERIFIED`
- **Confidence:** `HIGH`

---

## 1. Machine-Readable Evidence Artifacts

Every file path, line count, SHA-256 content hash, domain ownership assignment, inspected range, and runtime trace in this knowledge base is anchored in persistent tracking artifacts under `docs/project-intelligence/tracking/` and `docs/project-intelligence/evidence/`:

| Artifact File | Role & Verified Contents |
|---|---|
| [SOURCE_INVENTORY.json](../tracking/SOURCE_INVENTORY.json) | Reproducible baseline SHA-256 hash & line-count ledger of all **680** discovered workspace files (**628** text source files totaling **330,728** lines, plus excluded historical/generated/binary/secret entries explicitly itemized) + inspection status & inspected line ranges |
| [AUDIT_PROGRESS.json](../tracking/AUDIT_PROGRESS.json) | Per-module inspected file & line coverage rollup |
| [COVERAGE_SUMMARY.json](../tracking/COVERAGE_SUMMARY.json) | Exact denominator metrics (applications, source files, inspected lines, routes, endpoints, WS events, DB models, admin controls, features, findings, screenshots, test suites) |
| [AGENT_PROGRESS.json](../tracking/AGENT_PROGRESS.json) | Completion status & output counts across all `11` domain subagents and orchestrator workstreams |
| [FINDINGS.json](../tracking/FINDINGS.json) | Structured catalog of all `156` verified findings (`ARCH`, `DB`, `API`, `QB`, `FE`, `ADM`, `LRN`, `CMP`, `FIN`, `PET`, `SEC`, `PERF`, `UX`, `A11Y`) |
| [VERIFICATION_RESULTS.json](../tracking/VERIFICATION_RESULTS.json) | Exact exit codes, pass/fail counts & timings from all local checks |
| [ROUTE_INVENTORY.json](../tracking/ROUTE_INVENTORY.json), [API_INVENTORY.json](../tracking/API_INVENTORY.json), [COMPONENT_INVENTORY.json](../tracking/COMPONENT_INVENTORY.json), [DATABASE_MODEL_INVENTORY.json](../tracking/DATABASE_MODEL_INVENTORY.json), [FEATURE_INVENTORY.json](../tracking/FEATURE_INVENTORY.json), [ADMIN_CONTROL_INVENTORY.json](../tracking/ADMIN_CONTROL_INVENTORY.json) | Machine-readable structural inventories across routes, HTTP/WS handlers, UI components, Prisma models/enums, features, and Admin pages/controls |
| [browser-ui-audit.json](../evidence/runtime-traces/browser-ui-audit.json) | Headless Chrome `143.0.7499.169` CDP DOM telemetry across `34` rendered fixture screenshots |
| [impeccable-admin-detect.json](../evidence/impeccable-admin-detect.json) | Static `impeccable detect --json apps/admin/src` scan (`77` findings) |
| `evidence/test-logs/*.log` | Verbatim logs for `typecheck`, `builds`, `prisma validate`, `mobile lint`, `api jest`, `mobile test:api`, `readiness routes.test.mjs`, and Python `unittest` suites |

---

## 2. Explicit Scope Exclusions & Privacy Handling

In strict compliance with Operating Restrictions (Section 3 & Section 4):
1. **Excluded Secret Files (Never Read or Logged):** `.env`, `apps/api/.env`, `apps/admin/.env`, `apps/mobile/.env`, `oracle_sptc_backend.txt`, `rzp-key.csv`, `apps/api/secrets/*`, `google-services.json`, `GoogleService-Info.plist`, `/opt/testwise/*.env`. Only `.env.example` templates and source code consumers were inspected.
2. **Excluded Generated / Vendor / Build Trees:** `node_modules`, `.git`, `apps/{api,admin,mobile}/dist*`, `.expo`, `.gradle`, `.cxx`, `build`, `__pycache__`, `uploads/` (`9,238` runtime media files), `private-uploads/`.
3. **Excluded Large Binary / Historical Dump Archives (`>2 MB`):** Historical bulk scrapers/dumps (`all_questions_clean*.csv`, `Testwise-*.zip`, `data/question-bank-v4*`, `data/solution-site-audit-20261117`, `docs/pet` 1,259 historical PNGs/videos, `docs/readiness` 253 historical PNGs, `Testwise_Animations_Pack/` raw sources) were excluded from line-by-line review; active `data/question-bank-v5/` (`80,914` canonical JSONL + manifests) was analyzed programmatically via read-only summary/validation queries without dumping raw proprietary items.

---

## 3. Source Inspection Depth by Domain

All core application code across all **4** monorepo workspace packages (`@testwise/shared`, `@testwise/api`, `@testwise/admin`, `@testwise/mobile`), `deploy/oracle/*`, active `scripts/*`, and `apps/api/prisma/*` received full or deep targeted inspection across the 11 specialized domain agents plus orchestrator verification passes. Where any non-critical auxiliary UI or historical script lines were skipped or sampled, `SOURCE_INVENTORY.json` records the exact `inspected_lines` vs `line_count` rather than rounding up to `100%`.

---

## 4. Related Documents

- [CONFIRMED-FINDINGS.md](./CONFIRMED-FINDINGS.md)
- [CROSS-AGENT-REVIEW.md](./CROSS-AGENT-REVIEW.md)
- [COMPLETENESS-REPORT.md](./COMPLETENESS-REPORT.md)
- [BUILD-AND-TEST-RESULTS.md](./BUILD-AND-TEST-RESULTS.md)
- [RUNTIME-VERIFICATION.md](./RUNTIME-VERIFICATION.md)
