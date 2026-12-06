# The Claw: configured card openings

The Claw at `/claw` now uses its own `packContents/claw` catalog and the same
account purchase transaction as the existing packs. It starts empty, disabled,
and without a price. No illustrative cards are substituted for an unconfigured
catalog, and it is not inserted into the homepage's core vending tiers.

## Activate the backend

The frontend deploys through the existing Vercel main-branch workflow. The
account Function and catalog Rules also need deployment before setup. Deploy
Museum with the shared catalog update to preserve Claw source links there.

In Cloud Shell:

```sh
cd ~/rippr &&
git stash push -m before-claw-update -- firebase-client.js catalog.js functions/catalog-model.js admin/library-tools.js admin/odds-calculator.js settings-model.js &&
git pull --ff-only origin main &&
npm ci &&
npm ci --prefix functions &&
npx firebase deploy --only functions:ripprAccount,functions:ripprMuseum,firestore:rules --project rippr-2b01c
```

The stash preserves local generated-file edits that previously blocked pulls;
it does not delete them or touch `.env` files. Leave the newly generated
bundles in use. No payment keys, prices, saved catalogs, customer balances or
inventory are changed by this deployment. No Storage Rules/index deployment is
required. Firestore's deployment step compiles the Rules before publishing.

## Configure the game

1. Open `/admin?pack=claw` with the verified owner account, or select **The Claw**
   under **Admin → Packs**.
2. Set **Play price**. Add cards manually or browse **Site cards** with the
   existing library filters and picker. Uploaded photos, values, grades and
   per-pack site rarities work the same way as other packs.
3. Set each card's odds, or use the existing EV tools. Chances must total 100%.
4. Save and enable The Claw. A valid pool and an explicit price are required.
5. Open `/claw` and check **Cards & odds** before a play. Disabling the catalog
   stops new sales while already-awarded cards remain in the owner's inventory.

The catalog supports the existing 1,000-card/document-size limits. Edits affect
future plays; an interrupted play retains its originally authorized price and
catalog version. Ordinary packs, their prices, and the homepage vending layout
are unchanged.

## Customer behavior

The machine retains 35 gray capsules, tap-to-mix, Left/Right/Drop controls and
the capsule rarity sequence. The shown price is charged from site balance on
Drop. The server selects exactly one card using the saved odds and atomically
saves it to My items before the animation starts. The physical capsule and
claw positions present that result; they do not change its probabilities. The
page discloses this and shows a paginated card pool with odds/values/condition.

A successful paid play always presents its awarded card, including an empty
visual lane. The rarity sequence stops at that card's actual rarity, including
Special rare. Tap reveals its recorded artwork, value and condition. Add to
inventory confirms the already-saved item; Sell uses the existing server
sellback transaction and the shared confirmation preference. Play again returns
to the machine without automatically buying another play. Top-up/Stripe return
comes back to The Claw without an automatic purchase.

## Recovery and isolation

The client saves an operation ID and the exact purchase request before making
the account call. Unknown outcomes block new plays and expose **Resume opening**.
Retries and reload recovery send the same operation and authorized price/version;
no stored card copy is trusted as an award. A policy/runtime gate cannot erase
an uncertain intent. Only a server-confirmed missing opening receipt can release
that intent after a definite rejected request.

A Reset view during an awarded opening fast-forwards to the same card, without
another purchase. Reset cannot discard an unknown payment. Signing out or
switching runtime modes clears the visible result and isolates pending intents
by account and mode. Sell requests retain their own operation ID across unknown
responses and can verify a committed sale even after inventory shows it sold.

The account service retains its existing eligibility, paused-opening, closure,
payment-hold, credit-bucket, referral and Spark safeguards. Rendering waits idle
while payment is pending, then uses the existing single animation clock. Artwork
uses the site's bounded retry loader. Card pool previews are paginated in groups
of 24. Recent pulls and museum previews link Claw cards back to `/claw`.

## Validation

`npm run test:claw` builds the site/functions and runs the physics, recovery,
server purchase, admin, paid customer, source-link and top-up-return fixtures.
Browser tests use local mock services and never send real account/payment writes.

Validated: 13 recovery-controller tests, 8 server transaction tests, 13 catalog
checks, five capsule physics tests; admin at 320/390/1440px; paid play/reveal/sale
and error/retry/reload/account isolation at 320/390/1440px; source links at
390/1440px; Claw and existing pack top-up return paths at 320/390/1440px. The
full domain suite passed, with two nested-process diagnostic suites rerun outside
the execution sandbox after its process-spawn restriction. Build/site references
passed 25 pages / 1,397 local references.

New Rules cases cover public catalog reads, owner-only/versioned writes and
price/pool requirements. The Rules emulator artifact was not available in this
workspace, so emulator execution remains to be run with the project's normal
`npm run test:rules` environment. The Cloud Shell deployment above performs the
required compilation check.

## Arcade polish

The cabinet and card receipt have a compact mobile layout and a split art/details
layout on desktop. Left/Right/Drop remain the only controls on the cabinet.
The carriage accelerates smoothly, eases into the selected capsule lane, and
uses hinged fingers with a bounded carry sway. Intermediate capsule upgrades
are shorter; each tier still lands, and the final capsule waits for a tap.
A rarity-colored aura and short motor, grip, landing, upgrade and reveal cues
use one gesture-unlocked audio context, without downloads or idle sound loops.
Sound starts muted, remembers the customer's choice, stops on mute/offscreen/
page hide, and resumes an existing context on return when the browser permits.
A blocked browser exposes Enable sound for a new gesture.

Skip animation is offered only after a server award is known. It immediately
shows that same card and never submits another purchase. Reset also preserves
the original award. The machine and capsule stage retain the same dimensions;
rendering stops at rest, and capsule-only frames do not upload machine instances.

Fresh catches filters the existing latest twelve public site-opening records
to at most six Claw cards. It is labelled as a latest-site-opening snapshot,
not a complete Claw history. It contains no user identifiers, synthetic activity
or invented counts. Test records are isolated and labelled. The rail loads
near the viewport, starts no more than two image jobs together, and has manual
Refresh without polling. No new Function, Rules change or index is required
for this frontend polish, beyond the paid Claw backend activation above.

Focused checks: `node tests/claw-audio.test.mjs`,
`node --test tests/claw-catches.test.mjs`,
`node tests/browser/claw-polish.cjs`, and
`node tests/browser/claw-catches.cjs`; all are included in `test:claw`.

## Contained machine view

The price, help/odds/sound toolbar, play controls, status and recovery controls
are now part of the cabinet. The capsule sequence, card result, sell confirmation,
help and odds panels remain inside the same fixed glass area. Panels use native
nonmodal `dialog.show()` with absolute positioning, without a viewport backdrop,
page scroll lock or resizing the scene. The card actions stay pinned beneath a
compact art/details row. Long names retain full text for accessibility and a
title tooltip while the narrow layout limits visible title lines.

The current capsule tier has an explicit name and a seven-step color progression.
The final tier is labelled Final rarity; the result headline uses the actual
server-awarded rarity, with matching color, frame glow, value and condition.
The full rarity legend lives in Help to keep the ready machine uncluttered.

The contained panel controller makes covered cabinet controls inert, handles
Escape/cancel and focus return, stacks the sale confirmation above the same
card, and suppresses stale focus restoration on an account/mode change. Help
and odds pause presentation without cancelling an in-flight account request.
Sale confirmation still cannot close while its request is processing.

`tests/browser/claw-contained.cjs` checks all panels at 320/390/768/1440px and
all seven rarity outcomes, including stable glass bounds, no viewport modal,
page scrolling, focus/Escape and one purchase per play. The existing paid and
presentation regressions continue to cover retry, sell and interrupted openings.
This change is frontend only; it does not change cards, odds, prices or wallets.
