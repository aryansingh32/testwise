# Authentication Pages (`(auth)/_layout`, `intro`, `login`, `register`, `phone`)

- **Investigation date:** 2026-12-11
- **Repository branch:** `main`
- **Commit hash:** `53842ab7435bac8efbe2941d131f30c79590c14a`
- **Working-tree status:** Dirty (`apps/admin/*`, `apps/api/prisma/*`, `apps/api/src/*`, `package.json`, `packages/shared/src/*` modified/untracked; `apps/mobile/` clean relative to `HEAD`)

## 1. Scope & Investigation Methodology

Documents the unauthenticated route group `apps/mobile/src/app/(auth)/` and its shared form/auth helpers (`AuthForm.tsx`, `firebaseAuth.ts`). All claims are line-verified directly from extracted source reads.

### Source Files Inspected

| File | Total Lines | Inspected Line Ranges |
| :--- | ---: | :--- |
| `apps/mobile/src/app/(auth)/_layout.tsx` | 8 | 1–8 |
| `apps/mobile/src/app/(auth)/intro.tsx` | 173 | 1–173 |
| `apps/mobile/src/app/(auth)/login.tsx` | 5 | 1–5 |
| `apps/mobile/src/app/(auth)/register.tsx` | 5 | 1–5 |
| `apps/mobile/src/app/(auth)/phone.tsx` | 92 | 1–92 |
| `apps/mobile/src/components/AuthForm.tsx` | 183 | 1–183 |
| `apps/mobile/src/lib/firebaseAuth.ts` | 69 | 1–69 |
| `apps/mobile/src/lib/session.tsx` | 196 | 1–196 |
| `apps/mobile/src/components/Depth.tsx` | 62 | 1–62 |

---

## 2. Auth Group Layout — `apps/mobile/src/app/(auth)/_layout.tsx`

- **Page Identity:** `AuthLayout` wrapping `/intro`, `/login`, `/register`, `/phone` (`_layout.tsx:1-8`).
- **Protection & Redirects:** Redundant defense alongside `Stack.Protected guard={!user}` (`apps/mobile/src/app/_layout.tsx:168-170`): reads `useSession().user`; if signed in, renders `<Redirect href={user.onboarded ? '/home' : '/onboarding'} />` (`(auth)/_layout.tsx:6`).
- **Navigator:** `<Stack screenOptions={{ headerShown: false, animation: 'slide_from_right' }} />` (`(auth)/_layout.tsx:7`).
- **Pet Integration:** `PetProvider` sets `mode: 'hidden'` on unauthenticated sessions / `(auth)` routes (no `usePetPage` call in `(auth)/*`).
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED` (`Confidence: HIGH`)

---

## 3. Carousel Intro — `apps/mobile/src/app/(auth)/intro.tsx`

### 3.1 Page Identity
- **Name:** `Intro`
- **Route:** `/intro`
- **Source File:** `apps/mobile/src/app/(auth)/intro.tsx:1-173`
- **Parent Layout:** `AuthLayout` (`(auth)/_layout.tsx`)
- **Entry Points:** Default unauthenticated landing from `index.tsx:6`, `+not-found.tsx:11`, or sign-out reset
- **Auth / Platform Requirements:** Signed-out only; dark `arena` theme (`intro.tsx:85`)

### 3.2 Complete Visual Structure (Rendering Order)
1. **Ambient Background Layers (`intro.tsx:85-93`):**
   - `<Screen theme={arena} edges={['top', 'bottom']}>`
   - Two `Glow` halos (amber top-left, blue bottom-right) and 4 `Sparkle` elements (`aria-hidden`, `pointerEvents="none"`).
2. **Top Header Row (`intro.tsx:95-103`):**
   - Left: Brand wordmark `"Testwise"` (`"Test"` white + `"wise"` `#F59E0B`, `accessibilityRole="header"`).
   - Right: Language pill toggle (`<Pressable style={styles.lang} hitSlop={6}>`) with `language` Ionicon and inverse-language label (`'हिन्दी'` when `EN`, `'English'` when `HI`).
3. **Parallax Horizontal `Animated.FlatList` (`intro.tsx:105-142`):**
   - `pagingEnabled`, `width = useAppWidth()` (capped at `WEB_MAX_WIDTH = 1180` on web).
   - 3 slides (`intro.slide1*`, `intro.slide2*`, `intro.slide3*`, `intro.tsx:13-17`):
     - Slide 1 (`index === 0`, `intro.tsx:32-40`): Orbit rings + 4 `Avatar` badges (`"You"`, `"Charmie K"`, `"Rohan D"`, `"Iram S"`) + amber `"VS"` pill.
     - Slide 2 (`index === 1`, `intro.tsx:41-47`): Green circular `shield-checkmark` icon container.
     - Slide 3 (`index === 2`, `intro.tsx:48-57`): Two large overlapping glyph tiles: `"अ"` on amber + `"A"` on white.
   - Parallax: Hero moves at `±0.45 * width` opacity fade; `Reveal` animates title (`size={30}`, `accessibilityRole="header"`) + body (`size={16}`). Motion disabled when `useReducedMotion()` is `true`.
4. **Pagination Dots (`intro.tsx:144-148`):** 3 dots (`accessibilityRole="progressbar"`, active dot `width: 26`, `#F59E0B`).
5. **Bottom Action Stack (`intro.tsx:150-153`, centered `maxWidth: 520`):**
   - Primary `Button`: `t('common.continue')` on slides 0–1, `t('intro.getStarted')` on slide 2.
   - Ghost `Button`: `t('intro.haveAccount')` (`"I already have an account"`).

### 3.3 Interaction Tracing
| Control | Line | Condition | Action | State / API Effect |
| :--- | :--- | :--- | :--- | :--- |
| Language Toggle | `intro.tsx:99-102` | Always visible | `setLanguage(language === 'EN' ? 'HI' : 'EN')` | Updates `i18next` + local `language` immediately (`session.tsx:166-171`); no API call since `!user`; later adopted upon email `register` (`session.tsx:143-152`) |
| Horizontal Swipe (`FlatList`) | `intro.tsx:105-142` | 3 slides (`itemVisiblePercentThreshold: 60`) | Updates `index` via `onViewableItemsChanged` | Parallax interpolation via `scrollX` |
| Primary CTA (`Continue` / `Get started`) | `intro.tsx:151` | Always enabled | `goNext()` (`intro.tsx:74-82`) | Slides 0–1: increments `index` & `scrollToIndex`; Slide 2: `router.push('/register')` |
| Secondary Ghost CTA (`I already have an account`) | `intro.tsx:152` | Always enabled | `router.push('/login')` | Navigates to login screen |

### 3.4 Page Variants & Edge Cases
- **Prefetched Invite Language Preservation:** If a user switches to `HI` on `/intro` and creates an email/password account on `/register`, `SessionProvider.register` (`src/lib/session.tsx:143-152`) checks `language !== r.user.language` and sends `PATCH /v1/me/preferences { language }` (note: `loginWithFirebase` at `session.tsx:133-137` does **not** adopt pre-signup language, unlike `register`).
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED` (`Confidence: HIGH`)

---

## 4. Login & Register Routes — `apps/mobile/src/app/(auth)/login.tsx` & `register.tsx` (`AuthForm.tsx`)

### 4.1 Page Identity
- **Names / Routes:** `Login` (`/login` -> `login.tsx:1-5`) and `Register` (`/register` -> `register.tsx:1-5`), both thin wrappers around `<AuthForm mode="login" | "register" />` (`src/components/AuthForm.tsx:15-183`).
- **Parent Layout:** `AuthLayout`
- **Entry Points:** `/intro`, `/join` (signed-out path redirects to `/register`), switching between `/login` <-> `/register`, or fallback from `/phone`.
- **Auth / Config Flags:** Uses `config?.['auth.methods'] ?? { emailPassword: true, google: false, phoneOtp: false }` (`AuthForm.tsx:18`), but forces `google` and `phoneOtp` to `false` on web (`Platform.OS !== 'web'`, `AuthForm.tsx:19`).

### 4.2 Visual Structure (Rendering Order in `AuthForm.tsx:88-172`)
1. `<Screen edges={['top', 'bottom']}>` (`light` theme) -> `<KeyboardAvoidingView behavior={ios ? 'padding' : undefined}>` -> centered `<ScrollView maxWidth: 480>`.
2. Top bar: Circular Back button (`40x40`, `#F6F7F9`, `AuthForm.tsx:91-93`).
3. Brand badge: Amber square (`48x48`, white `trophy` icon, `AuthForm.tsx:95-97`).
4. Title (`variant="page"`) & subtitle (`auth.loginTitle`/`loginSubtitle` or `auth.registerTitle`/`registerSubtitle`, `AuthForm.tsx:98-103`).
5. Optional error alert banner (`#FEF2F2` background, `alert-circle` icon + `formError`, `AuthForm.tsx:105-110`).
6. Empty-methods fallback text (`t('auth.useMobileSignIn')`, `accessibilityRole="alert"`, `AuthForm.tsx:112`) when all 3 auth flags resolve `false` (e.g. web when `emailPassword: false`).
7. Email/password form (`methods.emailPassword === true`, `AuthForm.tsx:113-140`):
   - **Register only (`!isLogin`):** Name `Input` (`auth.name`, `person-outline`, focuses email on submit, shows `errors.displayName`).
   - Email `Input` (`auth.email`, `mail-outline`, focuses password on submit, shows `errors.email`).
   - Password `Input` (`auth.password`, `lock-closed-outline`, `secureTextEntry`, hint `auth.passwordHint` on register, submits on `go` if login, shows `errors.password`).
   - **Register only (`!isLogin`):** Referral code `Input` (`onboarding.referralTitle`, `gift-outline`, auto-uppercased `[^A-Z0-9]` max 10 chars; auto-prefilled from `storage.get('pending-referral')` on mount at `AuthForm.tsx:31-42`).
   - **Login only (`isLogin`):** Right-aligned link `"Get sign-in help"` (`t('auth.forgot')`, `AuthForm.tsx:133-137`). Note: no error/hint shown when support email missing until tapped; **opens `mailto:` instead of an in-app password reset flow** (`FE-006`).
   - Primary `Button`: `t('auth.signIn')` or `t('auth.signUp')`.
8. Social/OTP section (`methods.google || methods.phoneOtp`, `AuthForm.tsx:142-154`):
   - `"OR"` divider (`styles.divider`).
   - Conditional `Button` `"Continue with Google"` (`logo-google`, `secondary`, `loading={busy}`).
   - Conditional `Button` `"Continue with phone"` (`call-outline`, `secondary`).
9. Bottom mode switch (`AuthForm.tsx:156-161`): muted prompt + clickable `"Create one"` (`router.replace('/register')`) or `"Sign in"` (`router.replace('/login')`).
10. Legal footer (`AuthForm.tsx:162-168`): rendered only when both `config?.['legal.links']?.termsUrl` and `privacyUrl` are non-empty; renders `t('auth.terms')` and 2 link Pressables (`minHeight: 44`).

### 4.3 Interaction Tracing (`AuthForm.tsx`)
| Control | Line | Condition / Validation | Handler / API | State / Error Handling |
| :--- | :--- | :--- | :--- | :--- |
| Back button | `91-93` | Always shown | `router.canGoBack() ? router.back() : router.replace('/intro')` | Pops or resets to intro |
| Help / Forgot (`auth.forgot`) | `133-137` | Login mode only | Checks `config?.['support.contact']?.email`; calls `Linking.openURL('mailto:...')` | On missing email sets `t('auth.methodUnavailable')`; on `openURL` catch sets `t('auth.contactHelp', { email })` |
| Submit (`auth.signIn` / `auth.signUp`) | `44-71, 138` | Client Zod validation via `loginSchema` / `registerSchema` (`@testwise/shared`) | Login: `POST /v1/auth/login`; Register: `POST /v1/auth/register` (+ optional `PATCH /v1/me/preferences`) | Validation issues mapped to field `errors`; Register clears `'pending-referral'` if non-empty; `ApiError status===0` shows `t('common.offline')`, else `e.message`; `Stack.Protected` auto-redirects once `user` state updates |
| Google Sign-In (`auth.google`) | `73-85, 150` | Native only (`Platform.OS !== 'web'`) & `auth.methods.google` | `googleIdToken()` (`firebaseAuth.ts:26-46`) -> `POST /v1/auth/firebase { idToken }` | `FirebaseUnavailable` -> `Alert.alert(...)`; user cancel silently ignored; other errors -> `formError` |
| Phone Sign-In (`auth.phone`) | `151` | Native only (`Platform.OS !== 'web'`) & `auth.methods.phoneOtp` | `router.push('/phone')` | Opens Phone OTP flow |
| Mode Switch (`register`/`login`) | `158` | Always visible | `router.replace(isLogin ? '/register' : '/login')` | Swaps auth mode without stack growth |
| Terms / Privacy Links | `165-166` | Both `termsUrl` and `privacyUrl` truthy | `Linking.openURL(...)` | On catch sets `formError = t('common.error')` |

### 4.4 Web vs Native Differences & Edge Cases
- On web (`Platform.OS === 'web'`), Google and Phone OTP buttons are forcibly hidden (`AuthForm.tsx:19`) because Firebase native auth (`@react-native-firebase/auth`, `@react-native-google-signin/google-signin`) is only wired via native SDKs (`firebaseAuth.ts:14-35`).
- `i18n` key `auth.forgotSoon` exists in `en.ts:65`/`hi.ts:65` as an unused legacy key (`LEGACY`).
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED` (`Confidence: HIGH`)

---

## 5. Phone OTP Sign-In — `apps/mobile/src/app/(auth)/phone.tsx`

### 5.1 Page Identity
- **Name:** `PhoneSignIn`
- **Route:** `/phone`
- **Source File:** `apps/mobile/src/app/(auth)/phone.tsx:1-92`
- **Parent Layout:** `AuthLayout`
- **Entry Points:** `"Continue with phone"` button in `AuthForm.tsx:151`
- **Platform / Flag Guard (`phone.tsx:60`):** If `Platform.OS === 'web' || !config?.['auth.methods']?.phoneOtp`, renders `<Screen><StateView title={t('auth.methodUnavailable')} action={t('auth.signIn')} onAction={() => router.replace('/login')} /></Screen>`.

### 5.2 Visual Structure & State Machine
- **Header + Copy (`phone.tsx:66-68`):** Back circular button (`40x40`), `auth.phoneTitle`, subtitle (`auth.phoneSubtitle` before sending; `auth.phoneSent` with formatted E.164 number after sending).
- **Phase 1 (`!sent`, `phone.tsx:69-74`):**
  - Phone `Input` (`auth.phone`, `call-outline`, `phone-pad`, hint `"+91 …"`). Defaults non-`+` numbers to `+91` prefix stripping leading zeros (`e164()`, `phone.tsx:24-27`).
  - Inline red error text if present.
  - Primary `Button` `t('auth.sendCode')`, disabled until `phone.replace(/\D/g, '').length >= 10` (`phone.tsx:73`).
- **Phase 2 (`sent === true`, `phone.tsx:75-82`):**
  - 6-digit OTP `Input` (`auth.code`, `keypad-outline`, `number-pad`, `maxLength={6}`, `oneTimeCode`).
  - Inline red error text if present.
  - Primary `Button` `t('auth.verify')`, disabled until `code.trim().length >= 6` (`phone.tsx:79`).
  - Text Pressable `t('auth.changeNumber')` (`phone.tsx:80`) resets `sent = false`, `code = ''`, `error = null`.

### 5.3 Interaction Tracing & Failure Handling
- **`send()` (`phone.tsx:29-43`):** Validates `/^\+\d{10,15}$/` on `e164()` (shows `t('auth.phoneInvalid')`); invokes `sendPhoneCode(e164())` (`firebaseAuth.ts:49-52`); stores Firebase `Confirmation` object in `confirmation.current`; on `FirebaseUnavailable` triggers `Alert.alert(...)` (Expo Go warning), else shows `(e as Error).message`.
- **`verify()` (`phone.tsx:45-58`):** Calls `confirmPhoneCode(confirmation.current, code.trim())` -> exchanges Firebase ID token via `POST /v1/auth/firebase` (`loginWithFirebase`); offline `ApiError status===0` displays `t('common.offline')`, any verification failure displays `t('auth.codeWrong')`. Once `user` updates, `AuthLayout` / `SessionStack` redirects to `/onboarding` or `/home`.
- **Note:** Unlike `AuthForm`, `phone.tsx` does **not** load `pending-referral` from storage (new phone users still enter referral optionally on `/onboarding`).
- **Status:** `IMPLEMENTED_SOURCE_VERIFIED` (`Confidence: HIGH`)

---

## 6. Related Documents
- [PAGE-ROOT-AND-FALLBACKS.md](./PAGE-ROOT-AND-FALLBACKS.md)
- [PAGE-ONBOARDING.md](./PAGE-ONBOARDING.md)
- [COMPONENT-INVENTORY.md](../COMPONENT-INVENTORY.md)
- [API-INTEGRATION.md](../API-INTEGRATION.md)
- [LOCALIZATION.md](../LOCALIZATION.md)
