# Orders & Support Pages (`orders/*`, `support/*`)

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (`apps/admin/*`, `apps/api/prisma/*`, `apps/api/src/*`, `package.json`, `packages/shared/src/*` modified/untracked; `apps/mobile/` clean relative to `HEAD`)

## 1. Scope & Investigation Methodology

Exhaustive line-by-line inspection of student order history, single receipt sharing, support FAQs, ticket creation, and 6-second polled ticket conversation threads across all 5 files in `orders/` and `support/`.

### Source Files Inspected

| File | Total Lines | Inspected Line Ranges |
| :--- | ---: | :--- |
| `apps/mobile/src/app/orders/index.tsx` | 61 | 1–61 |
| `apps/mobile/src/app/orders/[id].tsx` | 95 | 1–95 |
| `apps/mobile/src/app/support/index.tsx` | 101 | 1–101 |
| `apps/mobile/src/app/support/new.tsx` | 75 | 1–75 |
| `apps/mobile/src/app/support/[id].tsx` | 82 | 1–82 |

---

## 2. Orders List (`orders/index.tsx`)

- **Page Identity:** `Orders` (`orders/index.tsx:20-61`), route `/orders`, parent `SessionStack` (`STUDENT_ROUTES`), entry from `/profile` (`profile.tsx:114`). Pet: `usePetPage({ route: '/orders', pageKey: 'orders', scrollKey: 'orders' })`, anchors `orders.overview`, `orders.list` (`:25, 29, 31`).
- **Data Flow:** `GET /v1/me/orders` (`queryKey: ['orders']`, `:26`).
- **Visual Structure & Interactions:**
  - `<Header title={t('orders.title')} fallback="/profile" right={<PetHelpButton />} />` (`:29`).
  - Loading / error / `<FlatList>` with pull-to-refresh (`:30-58`).
  - Each row (`Pressable`, `:41-53`) renders receipt icon, `o.descriptionEn`, `o.receiptNo · formatDateTime(o.createdAt, language)`, coin or rupee price (`o.provider === 'COINS' ? coinPrice(o.amountPaise) : formatRupees(o.amountPaise)`), and color-coded status (`PAID` green, `REFUND*` blue, `CREATED` amber, others red). Tapping pushes `/orders/[id]`.
  - Empty state renders `<StateView icon="receipt-outline" title={t('orders.empty')} />` (`:55`).

---

## 3. Order Receipt (`orders/[id].tsx`)

- **Page Identity:** `OrderReceipt` (`orders/[id].tsx:29-95`), route `/orders/[id]`, parent `SessionStack` (`STUDENT_ROUTES`), entry from `/orders`. Pet: `usePetPage({ route: `/orders/${id ?? ''}`, pageKey: 'order_detail', scrollKey: 'order-detail', mode: 'quiet_help_only' })`, anchors `order.overview`, `order.status`, `order.actions` (`:35-40, 51, 67, 89`).
- **Data Flow:** `GET /v1/me/orders/${id}` (`queryKey: ['order', id]`, `:41`).
- **Visual Structure & Interactions (`maxWidth: 560` centered):**
  1. Loading/error uses `<DetailState ... fallback="/orders" />` (`:42`).
  2. Header (`:48-65`): receipt number title, `<PetHelpButton />`, and `44x44` Share icon button (`:55-62`) sharing plain-text `receiptText` via `Share.share({ message: receiptText })`. *(Note `orders/[id].tsx:58`: calls `t('common.share', { defaultValue: 'Share' })` — `common.share` does not exist in `en.ts`/`hi.ts`, so Hindi screen readers fall back to English `"Share"`.)*
  3. Status hero card (`:68-72`): status icon (`checkmark-circle`, `return-up-back`, or `time`), large formatted amount, status label.
  4. Breakdown card (`:73-81`): item (`o.descriptionEn` — English-only field), conditional discount row (`o.discountPaise > 0`), payable total, receipt no, paid timestamp, provider payment ID, payment gateway label (`orders.providers.${o.provider}`).
  5. Optional Refunds card (`:82-87`): lists `o.refunds` when non-empty.
  6. Help button (`:89-91`, `order.actions`): secondary button (`t('orders.help')`) navigates to `/support/new` with prefilled `category: 'PAYMENT'`, `orderId: o.id`, `subject: 'Payment ' + o.receiptNo`.

---

## 4. Support Hub (`support/index.tsx`)

- **Page Identity:** `Support` (`support/index.tsx:32-101`), route `/support`, parent `SessionStack` (`STUDENT_ROUTES`), entry from `/profile` (`profile.tsx:152`). Pet: `usePetPage({ route: '/support', pageKey: 'support', scrollKey: 'support' })`, anchors `support.overview`, `support.contact`, `support.newTicket`, `support.tickets`, `support.faqs` (`:36, 44, 47, 63, 67, 85`).
- **Data Flow (`:37-40`):**
  - Reads `config?.['support.contact']` (email, `hoursEn`/`hoursHi`, `ticketsEnabled`).
  - `GET /v1/support/faqs` (`auth: false`, `queryKey: ['faqs']`).
  - `GET /v1/me/tickets` (`queryKey: ['tickets']`).
- **Visual Structure & Interactions (`maxWidth: 760` centered):**
  1. **Contact Card (`:46-57`, if `contact` present):** tappable `mailto:${contact.email}` link (`minHeight: 44`, `Linking.openURL`) + localized support hours.
  2. **My Tickets Section (`:59-83`, hidden only if `contact?.ticketsEnabled === false`):**
     - Header + **"New Ticket"** button (`support.newTicket`, `:64`) -> `router.push('/support/new')`.
     - Loading/Error/Empty (`support.noTickets`) or clickable ticket cards (`:70-80`) -> `router.push({ pathname: '/support/[id]', params: { id: tk.id } })`.
  3. **FAQs Section (`:85-93`):** Groups `faqs.data` by unique `f.category`; each `<Faq>` row (`:18-30`) toggles local `open` state with `aria-expanded={open}` to reveal `L(f.answerEn, f.answerHi)`.

---

## 5. New Support Ticket (`support/new.tsx`)

- **Page Identity:** `NewTicket` (`support/new.tsx:17-75`), route `/support/new`, accepts query params `{ category?, tournamentId?, orderId?, subject? }`, entry from `/support`, `/orders/[id]`, `/tournament/[slug]/results`. Pet: `support_new`, scrollKey `'support-new'`, anchors `support-new.overview`, `support-new.form`.
- **Visual Structure & Interactions (`maxWidth: 560` centered inside `KeyboardAvoidingView`):**
  1. Category radio chips (`:53-59`): `['GENERAL', 'PAYMENT', 'RESULT_APPEAL', 'TECHNICAL', 'ACCOUNT']` (preselected from `params.category ?? 'GENERAL'`).
  2. Subject `<Input>` (`:60`, prefilled from `params.subject ?? ''`).
  3. Multiline Message `<Input>` (`:61`, `minHeight: 120`).
  4. Inline error `<AppText>` (`:62`).
  5. Submit `<Button>` (`:63`): disabled until `subject.trim().length >= 3 && message.trim().length >= 3`; posts `POST /v1/me/tickets` `{ category, subject, message, tournamentId, orderId }`, invalidates `['tickets']`, and replaces route with `/support/[id]` (`:29-44`).

---

## 6. Support Ticket Thread (`support/[id].tsx`)

- **Page Identity:** `Ticket` (`support/[id].tsx:18-82`), route `/support/[id]`, entry from `/support`, `/support/new`, and `/privacy` (account delete request). Pet: `support_ticket`, scrollKey `'support-ticket'`, anchors `support-ticket.overview`, `support-ticket.thread`, `support-ticket.reply`.
- **Data Flow (`:28-43`):**
  - Polls `GET /v1/me/tickets/${id}` every `6_000ms` (`refetchInterval: 6_000`).
  - `send()` posts `POST /v1/me/tickets/${id}/reply` `{ body: reply.trim() }`, clears input, and triggers `refetch()`.
- **Visual Structure & Interactions (`maxWidth: 760` centered):**
  1. Loading/error falls back to `<DetailState ... fallback="/support" />` (`:45`).
  2. Chat thread `<ScrollView>` (`:50-61`): category/status subline + right-aligned (`mine`, `#FFF7E6`) and left-aligned (`admin`, `#F3F4F6`, labeled `t('support.team')`) message bubbles.
  3. Inline send error (`accessibilityRole="alert"`, `:62`) above composer.
  4. Bottom composer (`:63-70`): multiline `<TextInput>` + `48x48` Send `<Pressable>` (disabled when `!reply.trim() || busy`, opacity `0.4`).

---

## 7. Verification Status & Known Limitations

- **Verification Status:** `IMPLEMENTED_SOURCE_VERIFIED` (**Confidence: HIGH**) — All 5 files read completely line-by-line (`414` lines total).
- **Known Limitations:**
  - `orders/[id].tsx:58`: `t('common.share', { defaultValue: 'Share' })` omits `common.share` from `en.ts`/`hi.ts`, leaving the accessibility label untranslated in Hindi.
  - `orders/index.tsx:45` and `orders/[id].tsx:74`: Display `o.descriptionEn` directly (`OrderDto` lacks Hindi description handling in UI).
  - `support/[id].tsx:28`: Unconditionally polls every `6s` even if `tk.status === 'CLOSED'`.

## 8. Related Documents
- [Tab: Profile](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-TAB-PROFILE.md)
- [Tournament Detail & Results](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-TOURNAMENT.md)
- [Settings, Notifications & Privacy](file:///home/unknown/Desktop/projects/testwise/docs/project-intelligence/frontend/pages/PAGE-SETTINGS-NOTIFICATIONS-PRIVACY.md)
