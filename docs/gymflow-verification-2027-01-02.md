# GymFlow verification · 2 January 2027

**Release decision — hold production rollout.** Local development works again. Merchant acceptance, outbound delivery, device behavior, and mobile dependency remediation remain release work. This report covers the working tree, including existing uncommitted work. No deploy or commit was made.

## A. Environment

| Component | Verified state |
| --- | --- |
| Host | Native Ubuntu 26.04.1 LTS, x86_64, Linux 7.0.0-38-generic. The working directory is on an NTFS3 mount. Windows and WSL changes were unnecessary. |
| Toolchain | Node 24.21.0 and npm 11.19.0. Separate npm projects, a JavaScript Express API using generated Prisma TypeScript, Next 15.5.31, Expo 52.0.49, and shared design tokens. |
| Docker | Client and Engine 29.8.1, native service active, account in docker group. The CLI sandbox blocked socket access. Host checks confirmed the running daemon. Compose 5.5.1 validates the configuration. |
| Development | Existing native PostgreSQL 18.7, localhost port 5432, database gym_management. The optional Compose development service was left stopped because it would collide. The application returned HTTP 200 and a connected database from GET /api/health. |
| Test | PostgreSQL 16 Alpine container gymflow-postgres-test, healthy on 127.0.0.1 port 55432, database gym_management_test. A different server, port, and database name isolate the tests. Both Compose services have pg_isready probes. |
| Migrations | The first two applied development checksums matched. Existing data passed duplicate checks for the new indexes. Applied the existing payment migration and two new migrations to development. All five were applied to the fresh test service. Both migration ledgers are current and both live schema diffs returned no difference. |

The first new migration fills missing attendance, gym, member, audit and automation schema changes. The second allows non-payment outbox entries, adds delivery leases and unique event keys, and enforces one gym per gateway binding. Both Compose port mappings now use loopback. Test PostgreSQL still trusts local clients. Keep its data disposable. Existing database URLs and credentials were retained. No service reinstall, volume deletion, database deletion, reset or truncation was used.

See [local development and repeatable checks](local-development.md). On a dual boot system, dependencies with native binaries must match the running OS. The owner install initially contained Windows SWC and Tailwind binaries. Linux binaries are now installed.

## B. Backend

| Area | Result and scope |
| --- | --- |
| Registration, JWT and staff | Tested real bcrypt owner registration, staff creation, owner-only staff role changes, member provisioning and member login. Staff and owner web login and the member endpoint have separate role gates. JWT authentication checks the current account, gym and role. A role change invalidates the stale role on the next HTTP request. |
| Tenant data | Queries use the authenticated gym. Regression cases exercised two gyms across members, plans, assignments, attendance, payments, receipts, notification retry, settings, reports, search, staff and audit logs. Member pass lookup also requires the linked member. There is no independent PostgreSQL row-level policy verification. |
| Memberships | Creation and assignment produce pending payments. Successful verification activates the membership. Current access checks include the start and end dates. Future memberships were denied early entry. The owner workflow uses the payment service for manual assignments and renewals. The older assignment API also remains available. |
| Payments | Tested price derivation, explicit UPI references, invalid and duplicate requests, one receipt under concurrency, PDF content, rejection, cancellation, failed gateway retries, signed test events and receipt outbox behavior. The owner site no longer manufactures references. Payment history exposes a limited member view. |
| Razorpay | Corrected first-event handling, account and captured-state checks, stale work claims and event ID conflicts. Serialized order creation for the same pending payment. Existing tests use a stubbed Razorpay SDK and locally signed fixtures. Live merchant settlement, external network failure reconciliation and checkout completion still require provider testing. |
| Attendance | Server-generated PNG QR codes encode two-minute signed passes. Scan and manual entry take the same member row lock before reading the four-hour duplicate window. Two simultaneous submissions yielded one check-in. History, analytics, expiry, tampering, pending access and cross-gym refusal were exercised. Replay protection depends on the duplicate window exceeding the pass lifetime. |
| Operations | Checked dashboard data, CSV export, search, staff listings, audit reads, role restrictions, rate limiting, CORS and gym-specific SSE. SSE and rate limits use process memory. A shared store or broker is needed for multiple API replicas. A stream already open at role change lasts until disconnection or token expiry. |

Coverage is representative. Some controller branches, large tenant pagination, refunds, freezes, cancellation reconciliation, account recovery, and every combination of member and staff permissions were not certified. The API has no standalone TypeScript checking project. Node checked 47 JavaScript source files and Prisma generated its client. A concurrent receipt test emitted a pg 8 deprecation through Prisma's PostgreSQL transaction adapter. Recheck before adopting pg 9.

## C. Owner website

Next compiled successfully and generated 14 static pages. Its route table lists 12 entries including the framework not-found route. Chrome 159 exercised the root redirect, login and nine authenticated pages.

| Route | Browser evidence |
| --- | --- |
| / and /login | Protected redirect, registration, returning login, logout |
| /dashboard | Real summary after reload, charts and search including receipt PDF retrieval |
| /members | Empty state, registration, enabling mobile access, visible network error |
| /memberships | One-month plan, membership payment request and pending state |
| /payments | Blank reference blocked, manual verification with an isolated test record, receipt PDF download |
| /attendance | Empty state, manual check-in, recorded history |
| /automation | Manual queue action and workflow pause |
| /reports | Revenue display and CSV containing the test member |
| /settings | Gym contact and UPI configuration persisted after reload |
| /staff | Staff creation and persisted role change |

The Chrome run used the production build against the real test API. Desktop workflows ran at 1440px. All nine protected pages were navigable at 390px without document-level horizontal overflow. The sidebar, pastel cards, dark outlines and Manrope typography remain. Manrope is packaged locally after a Google Fonts loader failure. Pass input accepts a scanner acting as a keyboard or a pasted value. Browser camera capture, other browsers, and a full accessibility audit remain unverified.

## D. Member app

The client uses a member-only API, a guarded tab layout, Secure Store, a refreshed QR image, membership dates and status, recent visits, payment and receipt history, and a UPI handoff for a pending UPI request. The client keeps payment status pending until verification. It clears the session and cached data on logout or a rejected session. Server failures have retry states.

Four automated tests used real local HTTP and PostgreSQL with an in-memory storage adapter. Both Android and iOS Hermes exports completed. No Android SDK, adb, emulator or AVD was available. No device UI was exercised. Verify Secure Store across a real restart, deep linking to a UPI app, back navigation, biometric or device lock behavior, offline recovery, QR refresh after resume, and optical scanning on hardware. There is no verified native Razorpay checkout.

## E. External integrations

No payment provider or external recipient was contacted by the application tests. No provider credentials were present in the API environment. Use separate test accounts and local secrets outside source control.

### Razorpay

Set `RAZORPAY_KEY_MODE=test`, `RAZORPAY_ACCOUNTS_JSON` and `RAZORPAY_WEBHOOK_SECRET`. The JSON maps a credential reference to an object with `keyId`, `keySecret` and `accountId`. Each gym needs a unique verified merchant account. Bind the reference with the API's `src/scripts/bind-razorpay-account.js` using the gym ID and credential reference as its two positional arguments. Do not pass the private key on the command line. Configure the test dashboard to send signed JSON to `POST /api/webhooks/razorpay` over HTTPS. Exercise payment.captured, payment.failed, order.paid, redelivery and reconciliation against actual test orders. A locally verified webhook fixture is not evidence of a sandbox or live transaction.

### Outbox and scheduling

Registration queues a Sheets event and optional welcome. Payment creation and status changes queue payment and membership date snapshots. Successful verification also creates the receipt notification when enabled. The scheduler checks expiry days, pending age, and the gym's report hour. Defaults are 7, 3 and 1 days before expiry, pending for 24 hours, and 21:00 in the gym time zone. Set the owner phone with country code in Settings.

Set `NOTIFICATION_WORKER_ENABLED=true` and `NOTIFICATION_POLL_INTERVAL_MS` in the intended API environment after checking destinations. The worker checks scheduled jobs roughly every 15 minutes, with a minimum outbox poll interval of ten seconds. Manual runs enqueue work only for the authenticated gym. Payment receipts can also dispatch immediately when a provider is configured. Disabled or unavailable providers must never be interpreted as delivered.

Outbox event keys prevent duplicate scheduling. A 60-second lease protects each network attempt. HTTP failures use exponential retry delays up to five attempts. Unconfigured destinations remain pending. A successful provider response means accepted, not confirmed delivery to a handset. An interrupted process between HTTP acceptance and persistence can cause another attempt. Receivers must deduplicate using notificationId. Delivery receipts, late-event reconciliation and operational alerting still need external validation.

### Google Sheets through n8n

1. Import [the inactive workflow](../infrastructure/n8n/gymflow-sheets.json). Assign a Header Auth credential named `X-Webhook-Secret` in the webhook node. Its private value must match `SHEETS_WEBHOOK_SECRET` in the API and be at least 16 characters. Set `SHEETS_WEBHOOK_URL` to the published HTTPS webhook.
2. Connect Google Sheets OAuth in n8n with edit access only to the intended sheets. Set n8n variable `GYMFLOW_SHEETS_MAP` to a JSON object mapping each authenticated GymFlow gym UUID to its dedicated spreadsheet ID. Use separate spreadsheets per gym. Unknown gyms fail closed.
3. Create tabs named `Members` and `PaymentEvents`. Use this same header row on each tab.

```text
notificationId,gymId,event,memberId,name,email,phone,registeredAt,paymentId,membershipId,status,amount,currency,membershipStatus,startDate,endDate,updatedAt
```

4. Verify the n8n node versions, credentials and mapping in a test workspace. The workflow matches notificationId on retries and keeps a separate row for each status transition. Only enable it after confirming the destination and testing a duplicate delivery. The local tests executed the field-mapping code and a local HTTP receiver. No n8n deployment or Google write has been verified.

### WhatsApp

Use `WHATSAPP_PROVIDER=N8N` with `WHATSAPP_WEBHOOK_URL` and `WHATSAPP_WEBHOOK_SECRET` for an authenticated HTTPS workflow. The worker sends the event, gym ID, notification ID, recipient and payload with `X-Webhook-Secret` and `Idempotency-Key`. Route per gym and use approved business templates for proactive messages. For direct Meta delivery use `WHATSAPP_PROVIDER=META_CLOUD_API`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN` and a supported `WHATSAPP_API_VERSION`. The direct adapter sends free-form text. It needs template support for business-initiated messages outside the allowed customer service window. No live WhatsApp acceptance or delivery callback was verified.

## F. Security and dependencies

These are npm audit package counts, including dependency chains. The same advisory can mark multiple parent packages. They do not measure the number of exploitable paths in the apps.

| Project | Initial findings | Final findings |
| --- | --- | --- |
| Root | 0 | 0 |
| API | 5 high, 2 moderate | 0, including the production-only audit |
| Web | 1 high, 1 moderate | 0 |
| Mobile | 1 critical, 7 high, 20 moderate | 1 critical, 5 high, 18 moderate, same counts with dev dependencies omitted |

API direct dependencies flagged initially were the Prisma CLI and nodemon. Transitive findings involved @prisma/config, deepmerge-ts, effect, mysql2 and minimatch. Aligned the Prisma client, CLI and PostgreSQL adapter at 7.10.1, updated nodemon to 3.1.15 and declared bcryptjs in the API. The CLI now resolves deepmerge-ts 8.0.2, effect 3.22.6 and mysql2 3.27.0. The latter two are scoped overrides. The application uses PostgreSQL. MySQL is part of the CLI dependency graph.

The web finding marked Next directly through its PostCSS dependency. Pinned PostCSS 8.5.35 and kept Next 15.5.31. This avoids a framework major upgrade. Rerun the build and migration checks whenever refreshing overrides.

Mobile stays on Expo 52 with React Native 0.76.9. Corrected native dependencies, Expo Asset and the Router's missing query-string dependency. Patched PostCSS, the plist XML parser, Expo Router's semver and the URL decoder. The Metro bridge supplies the decoder's ESM default to query-string's CommonJS import. The proposed automatic lockfile fix mixed Expo 58 with 52 and downgraded Router, so it was discarded. The final lockfile resolves one Expo SDK.

### Remaining mobile audit inventory

| Scope | Severity | Installed packages | Upgrade considerations |
| --- | --- | --- | --- |
| Transitive | Critical | tar 6.2.1 | Expo CLI and cacache use this archive code on development and build machines. npm flags through 8.2.0. A test of 8.2.5 found an incompatible default export in SDK 52 CLI. A compatibility trial also produced invalid npm links. Neither trial was shipped. |
| Transitive | High | @expo/cli 0.22.28, cacache 18.0.4 | Parent findings from tooling dependencies. npm proposes Expo 58.1.5, a multi-SDK change. |
| Transitive | High | css-select 5.2.2, domutils 3.2.2, image-size 1.2.1 | CSS/SVG parsing and image processing. npm flags domutils through 4.0.2 and image-size through 2.0.2. No compatible automatic CSS-chain fix was identified. Verify actual runtime and Metro consumers before changing major versions. |
| Direct | Moderate | expo 52.0.49, expo-asset 11.0.5, expo-constants 17.0.8, expo-linking 7.0.5, expo-router 4.0.22 | npm suggests 58.1.5, 58.0.21, 58.0.16, 58.0.18 and 58.1.2 respectively. Upgrade them together along the supported Expo migration path. |
| Direct | Moderate | lucide-react-native 0.475.0, react-native-svg 15.8.0 | No automatic fix offered. SVG is a runtime dependency. This app uses bundled icons. |
| Transitive | Moderate | @expo/bunyan, @expo/config, @expo/config-plugins, @expo/metro-config, @expo/prebuild-config, @expo/rudder-sdk-node, xcode | Mainly SDK tooling and configuration paths. npm points to the Expo upgrade. |
| Transitive | Moderate | css-what 6.2.2, glob 10.5.0, minimatch 9.0.9, uuid 7.0.3 and 8.3.2 | Registry advisory boundaries point to css-what 8.1.0+, glob 15.0.14+, minimatch above 11.0.7 and uuid 11.1.1+. These cross current API compatibility boundaries. |

The mobile production-only graph still includes development tooling brought in by Expo. It is not evidence that tar is executed in the shipped Android or iOS bundle. Prioritize trusted builds and a coordinated SDK migration. Zero API and web audit findings only cover known registry advisories for these lockfiles.

Other hardening includes a browser origin allowlist, request validation, current database role checks, narrower member responses, safer CSV values, restricted SSE, bounded rate-limit entries and reduced logging of raw exceptions. The API uses Prisma and parameterized row locks. The previous unsafe test reset was removed. Environment files and build outputs are ignored. The owner browser stores a bearer token in sessionStorage. A deployment still needs a reviewed content security policy, host/proxy configuration, secret rotation policy and durable cross-instance controls.

## G. Test results

Final complete runs, counted once. The browser row counts explicit workflow checks. The API rows together equal 28 tests. The workflow mapping tests ran locally without n8n credentials.

| Suite | Total | Passed | Failed | Skipped | Cancelled |
| --- | ---: | ---: | ---: | ---: | ---: |
| API payment system, original 16 plus one new binding test | 17 | 17 | 0 | 0 | 0 |
| API original QR signing, tamper and expiry tests | 3 | 3 | 0 | 0 | 0 |
| API operations including QR, tenants, roles, scheduling, outbox, SSE and CORS | 8 | 8 | 0 | 0 | 0 |
| Member client HTTP and session tests | 4 | 4 | 0 | 0 | 0 |
| Sheets mapping tests | 2 | 2 | 0 | 0 | 0 |
| Production owner site in Chrome | 15 | 15 | 0 | 0 | 0 |
| **Total** | **49** | **49** | **0** | **0** | **0** |

The first complete payment run after database recovery passed 14 and failed two. The failures showed newly inserted webhook events were treated as already processing. The corrected implementation passed the original 16 before the additional test was added. An initial operations run failed during account linking. Correcting the conditional member update resolved that setup failure. The first browser report assertion expected a non-localized number. The page correctly rendered the thousands separator and the corrected runner passed.

Other successful gates were npm dependency listing, Compose validation, local health, Prisma validation, generation, migration status and diff on both databases, the repeatable test preparation command, JavaScript syntax checks, web and mobile TypeScript, the Next production build, Android and iOS Expo exports and git diff whitespace checks. Expo's compatibility check ran offline and is weaker than an online check. Mobile npm audit still exits with findings. Live gateway, Google Sheets, WhatsApp, physical devices and external n8n executions are unexecuted and excluded from the totals.

## H. Access and decisions required

- Provide an authorized Razorpay test merchant and test webhook setup through the API secret environment. No credentials are needed in chat.
- Connect n8n Header Auth, Google OAuth, dedicated spreadsheet IDs and a WhatsApp test sender with approved templates. Confirm owner phone numbers and the target gym mappings.
- Provide a compatible Android device or emulator and iOS testing access. Real optical scanning and UPI app handoff require device validation.

## I. Priorities before production

1. Move Expo and its native dependencies through a supported upgrade sequence, address the critical archive and remaining high findings, then repeat device tests and both exports.
2. Complete the Razorpay checkout and test-mode payment lifecycle, including a captured payment, an actual failure, retries and reconciliation. Verify actual settlement separately before handling live money.
3. Exercise the connected workflows with scoped test recipients. Verify provider outcomes, template approvals, delivery callbacks, failure visibility and retry behavior before enabling scheduled sends.
4. Add CI for the local commands, verify large tenant paging, review account onboarding and recovery, and test backup restoration and multi-instance deployment behavior before releasing.
