# Testwise UX audit

Reviewed the learner web app and admin console with Impeccable Audit, Adapt, Clarify, Harden, and Polish. The review covered navigation, keyboard focus, form feedback, header legibility, and recovery at 320 px and 1440 px. [Impeccable documentation](https://impeccable.style/docs/)

## Changes

| Area | What changed |
| --- | --- |
| Admin navigation | Find a page by name or section. Search filters the pages the current role can access. The mobile drawer supports Escape and moves focus into the destination when a link is followed. User Intelligence uses its analytics permission, and Announcements is reachable from the menu. |
| Admin forms and feedback | Higher-contrast placeholders and keyboard focus states. Error references wrap inside narrow panels, and empty states leave more width for their copy. |
| Pet Studio | Animation preview controls wrap below the preview when the panel is narrow, keeping playback reachable. |
| Learner navigation and forms | Keyboard focus rings remain visible on form inputs, including in forced-colors mode. Field messages are associated with their inputs. Headings expose levels, and compact headers can use two lines. The Compete header reflows when wallet actions need more room. |
| Learner sign-in and registration | Help, account, and policy links use the darker action color. The contrast ratio on white increases from 2.15:1 to 7.09:1 for the links that previously used the bright amber token. |
| Learner recovery | Missing pages name the destination in the return action. The shared error component gives English and Hindi guidance for network and service failures and shows progress during async retries. |
| Learner interactions | The duel clock follows server time, invite defaults follow the active code and preferences, and result screens skip clock updates when they have no rematch countdown. |

The source detector reported 181 design-token advisories across the two apps. These covered literal colors, type sizes, and radii. The pass focused on observed problems with navigation, readability, recovery, and layout. The advisories are styling-review leads and do not establish accessibility failures.

## Route inventory

The harness discovers 43 learner routes and 48 admin routes from source. Dynamic paths receive a fixture identifier. The home aliases, invite route, protected pages, onboarding, and unknown paths are included. A route must render past its startup screen before the layout check can pass.

| App | Routes reviewed |
| --- | --- |
| Learner entry and account | `/`, `/intro`, `/login`, `/register`, `/phone`, `/join`, `/onboarding`, `/home`, `/profile`, `/settings`, `/privacy`, `/notifications`, `/notification-settings`, `/missing-page` |
| Learner study | `/analysis`, `/mistakes`, `/practice`, `/practice/session`, `/tests`, `/exam/check`, `/exam/[attemptId]`, `/result/[attemptId]`, `/store`, `/series/[slug]` |
| Learner competition | `/arena`, `/duels`, `/duels/challenge/[id]`, `/duels/play`, `/duels/result/[id]`, `/tournament/[slug]`, `/tournament/[slug]/results` |
| Learner wallet and help | `/orders`, `/orders/[id]`, `/support`, `/support/[id]`, `/support/new`, `/wallet`, `/wallet/guide`, `/wallet/redemptions`, `/wallet/referral`, `/wallet/rewards`, `/wallet/reward/[id]`, `/wallet/topup` |
| Admin entry and operations | `/`, `/login`, `/missing-page`, `/settings`, `/admins`, `/audit`, `/security`, `/monitoring`, `/incidents`, `/runbooks`, `/maintenance`, `/alerts`, `/exports`, `/gdpr` |
| Admin content and learning | `/questions`, `/questions/new`, `/questions/import`, `/questions/queues`, `/questions/enrichment`, `/questions/analytics`, `/questions/:id`, `/taxonomy`, `/tests`, `/tests/new`, `/tests/:id`, `/store`, `/store/series/new`, `/store/series/:id`, `/cms` |
| Admin competition and users | `/tournaments`, `/tournaments/new`, `/tournaments/:id`, `/tournaments/:id/results`, `/duels`, `/compete`, `/proctoring`, `/users`, `/users/intelligence`, `/pet-studio` |
| Admin payments and communication | `/finance`, `/finance/orders/:id`, `/wallet`, `/payments`, `/business`, `/support`, `/support/tickets/:id`, `/notifications`, `/announcements` |

## Reproduce

```sh
pnpm --filter @testwise/shared build
pnpm --filter @testwise/admin build
pnpm --filter @testwise/mobile exec expo export --platform web --output-dir dist-readiness
AUDIT_WIDTHS=320,1440 AUDIT_ALL_SCREENSHOTS=1 AUDIT_NAVIGATION=1 AUDIT_AUTH_KEYBOARD=1 \
  AUDIT_STAKE_DUELS=1 AUDIT_TOURNAMENT_ROOMS=1 AUDIT_OUTPUT=/tmp/testwise-ux \
  node scripts/readiness/browser-audit.mjs
```

The browser audit uses local fixtures. Missing records exercise the error view on affected detail routes, and documented fixture interactions exercise selected populated flows. Real payments, live proctoring, and native hardware interactions require separate validation.
