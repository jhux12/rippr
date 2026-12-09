# Project interaction audit

Reviewed 2026-12-09, starting from `78d5d46`. This covers the 24 customer pages,
the shared navigation/checkout controls, and the admin workspace. Critical
interactive paths were exercised with local mocked services; this is not a
production carrier, payment, or SMS latency measurement. Backend-only code and
static email/legal content do not need decorative interaction effects.

| Requested principle | Finding and resulting behavior |
| --- | --- |
| 1. Pulse to confirm | Added a shared, finite 360ms local accent for confirmed customer actions. Likes, settings/profile saves, support submission, reward results/welcome claims, invite copying and tracking refresh use it only after their operation succeeds. Pending, failed and stale-account responses never receive a success pulse. Existing text remains the confirmation, including with reduced motion. |
| 2. Expand the same element | Already strong. Pack opening reparents the actual arena into its theater using a placeholder and FLIP; its card stage also preserves continuity. The Claw keeps its canvas, capsule and card result inside the same glass. These were retained. A transaction confirmation does not need to impersonate an expanding product card. |
| 3. Crossfade icons with blur | Menu/close, theater expand/contract, and opening/Claw sound icons now transition inside their existing button boxes. Effects last 160ms, apply only to small decorative SVGs, and become instant under reduced motion. Card artwork receives no new blur/filter. |
| 4. Rubber band past the edge | Checked each gesture surface. Grails/recent-pull strips retain native scrolling and local overscroll behavior. Hero/museum/wheel navigation is circular, while the Claw rail and foil-tear progress have deliberate physical limits. No artificial elastic layer was stacked over these controls. Native pinch zoom is preserved on the hero, legacy pack surface and Claw. |
| 5. Reveal with masks | Already effective in the actual torn foil seam and detached ribbon. Existing masks explain the physical opening, reuse bounded resources, and respect reduced motion. Static pages and ordinary saves were not given unrelated wipe animations. |
| 6. Stage the focus | Existing modal, phone-code, opening and Claw focus flows were retained and checked. The mobile admin drawer now focuses its current section, makes the covered workspace inert, and restores access/focus on close, selection, resize and sign-out. An active confirmation owns Escape before the drawer beneath it. |
| 7. Fitts' law | Enlarged missed mobile controls to at least 44px: grail arrows/pause, reward/referral actions, legacy account access, settings actions and policy buttons, and admin navigation/editor/odds controls. Relevant mobile inputs use 16px text. Larger admin fields retain a bounded, uncropped card preview. Inline prose links and desktop mouse controls were not indiscriminately enlarged. |
| 8. Hick's law | Reviewed the existing hierarchy: separate sign-in/sign-up, staged phone verification and shipping, inventory tabs, core/limited pack selection, and admin advanced/bulk filters. These already group choices progressively. Primary actions remain distinct, and pending controls temporarily prevent competing duplicate submissions. Existing pack visibility and navigation were retained. |
| 9. Doherty threshold | Added immediate, truthful Sending/Saving/Selling/Verifying/Refreshing/Working labels, busy semantics and known batch counts where feedback was incomplete. Fixed overlapping tracking refresh ownership. The target is input acknowledgement around 100ms; external operations may exceed 400ms and must never show invented success or early credit. |

## Concrete issues corrected

- **Tracking refresh race:** two click handlers previously owned the same button.
  Account reads could re-enable it while carrier sync was still unresolved.
  One coordinator now holds the lock across carrier sync and the canonical
  refresh. The wallet-change notification does not launch a duplicate page read.
  Carrier failures do not produce a success confirmation.
- **Hero touch identity and zoom:** a trusted two-finger spread previously
  changed the banner while page scale stayed at 1. The hero now tracks one touch
  identifier, ignores multi-touch, preserves vertical intent, expires stale
  gestures, pauses rotation during contact, and allows native pinch zoom. A
  compatibility click after a swipe is suppressed; fresh pointer/keyboard
  activation remains available. Tests distinguish the browser's native gesture
  suppression from the application's additional click guard.
- **Admin drawer focus:** the visibility transition could reject an immediate
  focus request. Only the transform animates on opening; the closed mobile
  sidebar is inert, and the covered workspace is inert while the drawer opens.
- **Ambiguous reward feedback:** claiming a welcome pack no longer labels the
  separate spin button as Spinning. The welcome action says Claiming and exposes
  its own busy state. Neither reward nor invite copying confirms before its
  receipt/clipboard operation completes.
- **Silent sub-actions:** profile confirmation/editing, support replies and
  attachments, phone changes, and admin library batches now identify the work in
  progress. Account-generation checks preserve ownership of late responses.

## Focus and choice review

Customer areas reviewed: landing/home hero and vending; auth/eligibility;
pack opening and Claw; rewards/referrals; inventory/profile, account settings
and closure; shipping request, tracking and Stripe return; community/museum;
How it works, Shipping, Help, About, Contact and policy pages. Admin navigation,
pack editing, library/imports, rewards/referrals, shipping/support, payment
review, account closure and overview/conversion areas were reviewed in source.
Representative protected pages used owner/customer fixtures rather than live
accounts. This is source coverage plus targeted interaction verification, not
a claim of manually exercising every possible saved account state.

The review found no reason to add more simultaneous choices or ambient motion.
Loading marks still mean pending work; confirmation accents mean completed work.
Native button/link semantics, keyboard alternatives, live statuses and existing
financial receipt/retry rules remain in place.

## Validation

Run `npm run test:interactions` with the project's installed Playwright browser,
or set `CHROMIUM_PATH=/usr/bin/chromium` when using the system Chromium. It builds
and runs:

- `interaction-motion.cjs`: confirmed-only pulse timing, finite ownership,
  reduced-motion/hidden/page lifecycle cleanup, icon states and stable geometry.
- `interaction-responsiveness.cjs`: held carrier/profile/support/phone responses,
  immediate pending state, duplicate locks and cleanup.
- `interaction-targets.cjs`: actual 320/390px target geometry and input sizing,
  with no overflow or cropped admin card preview.
- `admin-navigation-focus.cjs`: 320/390/1440px drawer, covered workspace,
  confirmation-first Escape, section selection, resize and account cleanup.
- `reward-feedback.cjs`: 390/1440px welcome/clipboard success, failure and
  late-account response behavior, without early success accents.
- `hero-gestures.cjs`: trusted mobile pinch/swipe/scroll, gesture lifecycle,
  click separation, native/keyboard links and mobile grail controls.
- Existing navigation, account-settings accessibility and brand-motion checks,
  plus the static built-site reference check.

Financial tests use local mocks. No live purchase, SMS, carrier label, catalog,
wallet, odds or account setting was changed by this audit. The update is
frontend-only and requires no additional Firebase deployment.

Longer-term performance work could separate a validated purchase receipt from
subsequent account-range refreshes, but that is a separate financial-state
change. The existing canonical refresh was intentionally retained here.

### Recorded result

The focused interaction suite and its existing navigation/settings/motion
regressions passed. Customer journeys, admin Spark/library/import recovery,
all five hero scenes at 320/390/768/1440/1920px, and pack reveal checks including
a short landscape viewport also passed. The 49 domain test files passed, with
the two subprocess-based diagnostic files rerun outside the command sandbox
(seven diagnostic cases). The final build/reference check covers 25 pages and
1,398 local references.
