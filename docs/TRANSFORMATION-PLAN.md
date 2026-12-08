# Testwise transformation: audit and implementation plan

2026-11-28. Scope: mobile-first web, preserve the existing visual identity, coins and all bot behavior. This is a repository audit, not certification of production. Existing uncommitted work belongs to the user and must be preserved. No production mutations or deployment are authorized by this document.

## Findings verified in source

- Nest/Prisma/Postgres API, Redis, Expo web learner app and React admin already provide a substantial base. Extend these; do not introduce replacement services.
- Tournament registrations lock the tournament row, but use tournament terms fetched before the lock. Waitlist promotion also needs serialized capacity enforcement. Model format labels are not evidence of complete team support.
- Existing duel orchestration uses process-local queues and match maps. Paid duels model two players. Configurable teams and executable programming contests are future work, not shipped capabilities.
- Attempts freeze question content and grade server-side. Answer saves currently check openness before writing; submission reads answers before its transaction. Concurrent operations can therefore disagree about the answers scored. Browser visibility/offline signals are evidence for review, not proof of cheating.
- Config schemas, defaults, permissions, change history and audit records exist. Concurrent saves can overwrite each other; previews, rollback and stale-edit protection need completion. Default fallback must not silently conceal invalid financial configuration.
- Wallet, coin purchase, orders and ledger infrastructure exist. Insufficient-balance redirects lose purchase intent; payment resumption must preserve order identity and never automatically repurchase the original item.
- Existing screen-review evidence is partly fixture-based. A route rendering an error state is not a validated successful payment, registration or completed match.
- Local content inventory reports 79,809 draft questions, 47,910 without substantive explanations and Hindi review pending. These are file inventory counts, not production publication counts.
- Existing readiness documents explicitly withhold launch approval. Local load results do not prove production capacity. Same-host backups do not constitute disaster recovery.

## Protected boundary

Do not edit duel bots, their algorithms, tuning, configuration values, eligibility or behavior. A file-hash baseline is recorded before changes. Generalized human-team competitions should be a separate extension of tournaments, using existing wallet/content infrastructure; do not retrofit or replace the bot duel engine. Changes to shared configuration plumbing must leave bot schemas and values unchanged. Coin balances remain the primary gameplay currency.

## Product and market direction

Start with college clubs and early-career learners competing in aptitude, programming knowledge and selected exam topics. These overlap in audience and make organizer-led acquisition practical. Support broad categories in the data model, but initially schedule a small number of populated competitions. Do not launch dozens of empty queues. Offer free practice continuously, scheduled competition windows and private institutional events; increase frequency only when measured fill rates justify it.

Testwise's proposed advantage is the complete loop: discover → practise → compete with peers → understand mistakes → targeted revision → return. Cash prizes alone are not durable differentiation. Losing participants need explanations, skill feedback and an appropriate next practice session. Avoid loss-recovery prompts and pressure to buy more entries.

Competitor evidence reviewed on 2026-11-28 (prices/promotions are not stable):

| Platform | Customer expectation / implication | Primary source |
|---|---|---|
| Testbook | Broad exam preparation and subscription value; competing only on mock-test quantity is weak | https://testbook.com/pass |
| Adda247 | Exam-focused bundles and teaching ecosystem; use a narrow initial audience rather than copying the catalog | https://www.adda247.com/subscription-adda.html |
| Unstop | Institution-led competitions and team registration; recruit organizers as distribution partners | https://api.unstop.com/competitions/brand-alchemy-global-entrepreneurship-week-2026-aryabhatta-college-du-delhi-1775299 |
| CodeChef | Skill divisions and competitive identity; novice-safe competition matters | https://www.codechef.com/ratings/divisions |
| HackerRank | Contest organization and programming assessment; executable code needs isolated judging, not quiz scoring | https://support.hackerrank.com/articles/7535813777-introduction-to-contest |
| LeetCode | Recurring contests and progression; make schedule and rating rules predictable | https://leetcode.com/contest/ |
| Kahoot | Hosted group engagement and organizer products; institutions can fund participation | https://kahoot.com/register/kahoot-study-pricing/ |
| Wayground | Detailed teacher reports; organizers need learning outcomes, not just podiums | https://help.wayground.com/support/solutions/articles/158000432331-understanding-your-common-assessment-class-report-for-teachers |
| Duolingo | Meaningful learning activity and social return loops; measure progress rather than raw screen time | https://blog.duolingo.com/time-spent-learning-well/ and https://blog.duolingo.com/friends-social-features/ |

These comparisons inform positioning; they do not establish demand for Testwise. Validate with organizer interviews, repeat participation and paid conversion.

## Sequenced implementation and acceptance criteria

Effort estimates are engineering days for an experienced contributor, excluding external approvals and content creation.

| Priority / problem | Change and affected modules | Expected impact | Effort | Acceptance criteria |
|---|---|---|---|---|
| P0 answer-save / submit race | Serialize attempt writes and grading on the same database row; attempts service | Consistent scores; prevents post-submit edits | 1–2 | Concurrent save/submit has one valid ordering; ownership, unstarted and closed attempts rejected; retries remain idempotent |
| P0 changing joined terms | Snapshot competition rules, scoring, fees, rewards and policy versions on registration; registrations/tournaments/schema | Trust and reproducible settlement | 3–5 | All joining paths use locked current terms; edit cannot affect active registrations; snapshots displayed and used during settlement |
| P0 seat oversubscription | Same tournament lock for paid/free/waitlist promotion; idempotency recheck under lock | Reliable capacity and refunds | 2–3 | Concurrent joins never exceed capacity, no duplicate debit, timeout releases seats exactly once |
| P0 configuration overwrite | Version preconditions, serialized config writes, preview and validated rollback; config API/admin | Safer operations | 2–3 | Two editors cannot silently overwrite; invalid versions rejected; history identifies actor; rollback creates a new audited version |
| P0 payments | Preserve intended destination and required coins; recover existing orders; wallet/checkout/provider webhook | Better conversion without duplicate charging | 2–4 | Cancel/reload/network failure resumes same order; verified callback only credits once; intended purchase still needs confirmation |
| P0 anti-cheat fairness | Server deadlines, frozen answers/scoring, event replay protection, evidence review; attempts/proctoring | Trustworthy results | 3–5 | Client cannot set score; repeated events deduplicate; reconnect does not imply guilt; appeal/audit trail available |
| P0 content readiness | Publication checks for key, explanation, translation and provenance; questions/import/admin | Genuine learning value | 3–5 plus editorial | Paid published content meets declared language and accuracy requirements; reviewed representative sample |
| P1 mobile journey | Refine current components; intro/auth/home/store/arena/room/exam/results/wallet/settings/admin | Less confusion and abandonment | 4–7 | 360/390px and desktop; keyboard, loading/empty/error/disconnected states; no unsupported claims or clipped actions; clear next practice step |
| P1 teams / lifecycle | Tournament Team, TeamMember, Invitation, CompetitionRuleSnapshot; lifecycle worker and existing ledger | Broader competitions | 8–15 | 1/2/3/configurable team sizes, roster locks, team aggregation/ties, cancellation/refund, recurring and fill-to-start rules tested; bots untouched |
| P1 actionable BI | Backend events and ledger-derived reporting in existing admin analytics | Sustainable decisions | 4–7 | D1/D7/D30 cohorts with denominator/timezone; winners vs non-winners; genuine acquisition, fill, cancel, complete, purchase/refund metrics; no fabricated CAC/LTV |
| P1 reliability | Reconnect protocol, authoritative state, idempotent worker jobs, alerts, backup restore | Recoverable operations | 4–7 | Multi-instance/restart tests, reconnect during match, payment reconciliation, off-host restore drill, on-call runbook |
| P2 institutions / sponsors | Organizer roles, branded private events, reporting and contracted budgets | Diversified revenue | 5–10 | Tenant isolation, approved prize funding, organizer exports; paid pilot renews |
| P2 executable coding | Isolated resource-limited judge with versioned tests/languages | New audience | Separate project | No network/host access, bounded CPU/memory/time, reproducible results and security review before launch |

## Configuration and architecture rules

Keep relational categories/subjects/topics; avoid enum additions for every audience. Separate competition format (engine capability) from editable rules (validated data). Admin cannot safely invent an unimplemented scoring engine. Use published configuration versions and immutable snapshots; validate prize totals, minimum entrants, capacity, deadlines and fees together. Preview is read-only; rollback is a new validated version, never history deletion. Active matches retain their accepted version. Do not trust browser prices or claimed winners.

Team architecture must define captain invites, eligibility of every member, payment responsibility, partial-roster handling, substitutions, individual-vs-shared question sets, aggregation and ties before implementation. Prefer immutable roster once play starts. Use DB transactions for seats and money, Redis for disposable presence/cache, database-backed jobs/outbox for settlement. A socket adapter alone cannot recover process-local match state.

## Economics: explicit illustrations, not forecasts

Measure coin sales, coin spending and earned platform revenue separately. Unspent purchased value and earned rewards require ledger reconciliation; revenue recognition and taxes must follow the business's actual accounting policy. Platform fees are not all profit.

Example paid room: 50 participants × 100 coins, illustrated at ₹0.10/coin = ₹500 entry value. With 80% rewards, ₹400 funds prizes and ₹100 remains before costs. Assuming ₹12 payment collection allocation, ₹10 infrastructure/support variable cost and ₹5 refund/fraud reserve gives ₹73 contribution before acquisition, taxes and fixed costs. If a fixed ₹400 prize is guaranteed but only 30 join, contribution becomes negative before costs. Enforce minimum funding or obtain a recorded sponsor budget; never silently reduce an advertised guarantee.

Illustrative monthly completed-room scenarios at that same ₹73 contribution: 100 rooms = ₹7,300; 500 = ₹36,500; 2,000 = ₹146,000, before fixed payroll/content/hosting/taxes/acquisition. These volumes imply 5,000 / 25,000 / 100,000 paid entries, not distinct customers. Room throughput does not establish demand.

Illustrative acquisition: ₹10,000 campaign / 200 first purchasers = ₹50 purchaser CAC. At ₹20 contribution per active payer-month and 3 months retained, contribution LTV = ₹60, leaving little margin. Track cohort-based retained contribution; do not infer LTV from registrations. Institutional contracts and sponsors may improve economics but require sales/support effort and real signed budgets.

Low-budget launch: recruit 5–10 college clubs, give hosts scheduled free events, publish useful question explanations, allow friend/team invitations with consent, and measure repeat host and participant participation. Reward referrals only after genuine qualifying activity with abuse controls. Weekly review: activation, D7 learning retention, room fill/completion, non-winner retention, contribution and support burden. Do not scale paid acquisition until retained contribution supports it.

## Release evidence required

Run current tests/typechecks/builds; verify real successful and failed journeys on staging, not only static fixture screenshots. Test simultaneous registrations, scoring/save races, duplicate provider callbacks, refunds, reconnection and API restart. Inspect every route with the correct role and representative backend data. Verify current production migrations, health, backup restore, published content, monitoring and payment credentials without exposing secrets. Production deployment/restarts/database changes need the user's approval. Unverified items remain explicit launch blockers.

## Implementation progress — continuation

Completed locally: frozen per-attempt scoring policy; validated config preview and history restoration with stale-version protection; Questions/Settings/History error states; mobile Settings overflow fix; conditional reward transitions and result-reopening serialization; entry-funded start funding checks. See `TRANSFORMATION-CHANGES.md` for evidence and limitations. Full join-time immutable snapshots, team engines, sponsor funding validation and real end-to-end/local database concurrency evidence remain open. No production readiness approval is implied.
