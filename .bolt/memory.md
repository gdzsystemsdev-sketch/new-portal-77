# Project memory

## Product intent & audience

- "Mini Cookies" Agency Admin Portal + Creator (Model) Portal — internal admin tool plus creator-facing portal for a talent/creator agency; not public-facing.
- All 9 Admin sections complete: Dashboard, Statistics, Payouts, Schedule, Staff, Onboarding, Competitions, Library, Tasks.
- Model Portal complete: onboarding, streaming, off-platform, subscriptions, settings, competitions, credentials, library, meetings, stream ideas, scripts & PPV flows, statistics.
- `/model-overview` is the per-creator admin summary page: shows every item/setting/note/payout/upload a model enters anywhere in the Model Portal, with live sync (saves, cross-tab `storage` events, window focus) and a collapsible Raw Model Record Inspector.
- `/model/credentials` ("Credentials Vault"): masked entries with Show/Hide/Copy; never store actual secrets.
- Onboarding (6 steps, "Welcome to Mini Cookies!" + live progress bar) flows data into Model Settings, streaming Vault, admin Schedule, roster badge; all surfaced on `/model-overview`.
- Strictly no fabricated data — records start zero/empty; derived figures from real data only.
- Model Portal is entered via Admin "Viewing as" creator selector — no separate model login.

## Brand personality & voice

- Minimalist, modern dark-mode SaaS aesthetic; crisp and understated.
- Wordmark "Mini Cookies." with trailing period accented in pink.

## Visual design & UX direction

- Palette: pure black (#000000) canvas; cards #0A0A0A / #111111 with thin borders; pink (#FF1493) accent for active states, primary actions, pills, progress bars, badges; white primary text; gray (#888888) secondary. Do not alter the design system.
- **Model Portal UX standard:** mobile-first, single-column centered, generous padding; body 16–18px, headings 22–26px bold; controls ≥48–56px; no dense tables/tiny text.
- **Quick Links tile pattern:** header + 2-col mobile / 3-col desktop grid of dark tiles with rounded colored icon badges, bold title, 1-line subtitle; sub-views open with `← Back`.
- Top header: Menu toggle + wordmark left; `Admin`/`Model` switcher pill + Logout right. Shared left drawer with pink active highlight; hosts Snapshot Export/Import/Reset.
- Admin page pattern: pink primary + secondary config action → filter bar → KPI row → breakdown/ledger cards → detail drawer/modal. `/model-overview` uses card-grid UI with accordion sections + jump pills + Expand/Collapse All.
- Platform rosters: Streaming = Stripchat, Chaturbate, MyFreeCams + 2 optional; Off-Platform = WhatsApp, Telegram, Snapchat + 2; Subscription = OnlyFans, Fansly + 2; optional names via `minicookies_platform_config`.
- `/model/subscriptions`: 6 tiles. `/model/settings`: 5 tiles with big pink save buttons + saved-confirmation.

## Decisions, constraints & rationale

- Stack: Vite + React, Tailwind, lucide-react, `@/` alias (per `.bolt/prompt`); React Router; `/` → `/dashboard`; route-based role gating.
- **Repo-backed JSON snapshot system:** `src/data/projectSnapshot.json` is primary baseline for all non-media data. Zero Supabase/network/`.env`. Session updates mirrored to `localStorage` (`minicookies_*`, per-creator); "Reset to Repo Snapshot" clears session changes. Shared snapshot store (`getSnapshot()` with `.kv`/`.tables`) used everywhere; keyed by shared model matcher.
- Null-safe helpers (`safeTrim`, `safeArr`, `safeObj`, `[]`/`{}` fallbacks) required for all field access.
- **Unified vault collector** aggregates uploads from all three vaults for `/model-overview`'s Content Vault; new features must register items with it.
- Download helper: real file for valid data/live URLs; expired session blob URLs fall back to clean `.json` metadata record. Uploads >2.5 MB stay session-only previews via `URL.createObjectURL`.
- **Payout sync:** `/model/settings` writes payout details in the exact shape `ModelStatistics.tsx` and `/model-overview` read; both model and admin payout sides read the same ledger.
- **`/model/statistics` fully wired to real data:** earnings/hours/next payout from real entries; per-platform batch cards with 5-stage payout progress (1. Unrequested → 5. Payment Issued); "Request Payout" unlocks Issue Payment on admin Payouts. `CategoryKey` type lives in `@/lib/statistics`.
- Dashboard locked; roster (Sara, Amy) drives creator selectors. Never modify completed pages — add features via new files + drawer/router updates.
- **Per-model platform scoping:** model-facing lists show only platforms assigned to that model; "Viewing as" switch instantly re-scopes.
- **Activity status badges** editable from hub pages; inner rows read-only for the model; sync live to `/model-overview` and Earnings.
- **Stream Ideas:** three fixed categories; per-model persistence in `minicookies_stream_ideas` + snapshot; model ideas tagged `Model Idea` vs `Agency Idea`; no defaults seeded.
- **OnlyFans & Subscriptions accordion on `/model-overview`:** single collapsible section with four admin-editor subsections, each with Custom / General Note composer (custom tag as pink pill with exact text). Model side read-only.
- **Off-Platform architecture (finalized):** single reusable admin template on `/model-overview`; three fixed categories (Custom Requests, Scripts, App Promo Content) with per-entry platform pill selector; persistence keyed by (model, app, category). `/model/off-platform` is read-only mirror with pink platform badges and per-app filter pills.
- **Profile change request flow (complete):** `/model/settings` "My Profile & Bio" shows live profile fields read-only + "Request Profile / Bio Change" composer (bio, stage name, about/persona notes, per-platform usernames, reason). Submitting creates a pending request with "Pending Admin Approval" banner and a Request History list (Approved/Rejected + admin note). Admin review block on `/model-overview` ("Profile, Gear & Boundaries") shows Current vs. Suggested diff with Approve & Apply (writes to live profile, stamps review date dd/mm/yyyy), Edit & Approve, and Reject with optional note; bidirectional notice log (model→admin on submit, admin→model on review). "Streaming Identity" group shows shared stage name + per-platform usernames.
- **Onboarding identity step:** stage name labeled as shared across all streaming platforms; onboarding submit syncs stage name + every per-platform username (incl. custom roster platforms) into the model's saved profile; consumed by Settings and Overview.
- Verify changes with typecheck + build before declaring done; re-read files before surgical edits (a prior rewrite reportedly failed to persist once).

## Open questions & assumptions

- Legacy off-platform briefs migrated as notes during the per-app phase: confirm whether any residual legacy entries need remapping into the (model, app, category) template structure.
- Sandbox preview model doesn't persist onboarding state by design — profile change request flow should be exercised with a real roster model selected.
- Assume no authentication beyond route-based role gating is needed (per current single-device/localStorage architecture).