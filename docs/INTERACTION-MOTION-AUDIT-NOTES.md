# Interaction motion source audit

Baseline: commit `78d5d46`, before the implemented follow-up below. Line
references in the baseline sections describe that revision.

Scope: customer navigation/home/landing, pack opening, Claw, inventory/profile,
rewards, Community/Museum, account settings, shipping/support, payment return,
and admin source. This is source evidence, not a claim of measured performance
or a cross-browser pass. Static information/legal/email pages do not need all
of the motion techniques below.

## 1. Pulse to confirm — partial

- Existing `navigation.js:20` logo accent is a short owned pulse on hover,
  press and keyboard focus. It is **not** a success confirmation.
- Existing `navigation.css:108` sparkle breathing is loading feedback and
  should remain distinguishable from success.
- Actual success is safely written after server responses in `profile.js:123`,
  `account-settings.js:54`, `museum.js:163`, `community.js:86`, `rewards.js:11`
  and `admin/admin.js:307`. Those paths mostly change text/status only.
- Recommended polish: one brief local control/status accent after confirmed
  success, including copying a link. Do not pulse success at request start or
  for optimistic likes; a pending or failed operation must not celebrate.
- Use a static check/border/text equivalent for reduced motion; preserve
  announced text and do not refocus the page for a cosmetic effect.

## 2. Expand the same element — strong in the core flows, partial elsewhere

- `opening.js:205` physically moves the existing arena into its theater and
  performs a FLIP transform, with a placeholder keeping page geometry stable.
- `opening.js:305` similarly retains and repositions the actual card stage.
- The Claw uses one fixed glass/canvas area; its native nonmodal panels remain
  inside that glass (`src/claw-panels.js`, `claw.html`).
- Native FAQ/details and profile search retain their own containers but expand
  instantly. That is functional continuity rather than animated expansion.
- Keep payment, address and destructive confirmations as deliberately staged
  dialogs. Expanding every CTA into an editor would harm predictability.

## 3. Crossfade icons with blur — mostly absent; low-cost opportunity

- Hamburger/close uses `display:none` (`navigation.css:44–46`).
- Expand/contract uses `display:none` (`opening-theater.css:17–18`).
- Opening and Claw sound-on/off similarly switch visibility directly.
- Good bounded enhancement: overlapping decorative SVG states with opacity,
  120–180ms transform and at most 1–1.5px blur, keeping the button geometry,
  accessible label and focus target stable. Reduced motion switches instantly.
- Never apply this filter treatment to card photos. The last Claw layout
  change explicitly removed nested stage/image filters after reproducing a
  compositor issue that hid an already-loaded raster image (`claw.css` end).

## 5. Reveal with masks — present where it serves the physical metaphor

- `opening-foil.js:59–61` updates a clipped foil seam; the separate 64-segment
  ribbon uses a bounded owned animation clock. This is a real mask reveal.
- Grail/recent-pull and Museum transitions mostly use opacity/translation.
  Those simpler effects are appropriate for browsing and readable text.
- Do not add clipping to transactional status text, focused controls or card
  artwork as a generic page decoration. A subtle menu/content reveal may be
  added locally if its hidden descendants stay untabbable/inert.

## 6. Stage the focus — strong, with consistency work possible

- Navigation and top-up dialogs restore focus and stage content against a
  native modal backdrop (`navigation.js:90–115`, `:225–230`).
- Auth directs invalid field, phone-code and return-to-phone focus
  (`auth.js:58`, `:131`, `:156`). Account settings preserves draft text and
  focuses failures and the next phone step (`account-settings.js:9`, `:75`).
- Opening directs focus to Rip, Skip, Next and final results as phase changes
  (`opening.js:199`, `:261`, `:323`, `:368`).
- Museum, landing grails and recent-pull previews capture/restore their trigger.
- Claw blocks covered controls, pauses presentation for Help/Odds, restores
  focus on Escape, stacks sale over the same card and suppresses stale focus
  on account changes (`src/claw-panels.js`). This is intentionally nonmodal
  and should not acquire a global page blur or scroll lock.
- Admin moves focus into its selected workspace and item editor; unsaved and
  destructive changes use explicit dialogs (`admin/admin.js:83`, `:147`,
  `:266`). Native dialogs provide containment where no custom focus logic
  exists; a missing explicit return listener alone is not evidence of a bug.

## Motion policy

Most visual sheets already provide `prefers-reduced-motion` handling. New
interaction polish should use one owned effect, cancel previous effects for the
same element, avoid perpetual success animation, stop offscreen/hidden work,
and preserve semantic state independent of animation completion. Static
information and email templates should stay mostly motion-free.

## Implemented follow-up

- `navigation.js` now provides optional `window.RipprFeedback.confirm(element)`
  for a successful action. It uses one 360ms local scale/ring accent per element,
  replaces a prior accent, preserves text/focus/layout and inline styles, and
  cancels on reduced motion, hidden page or page exit. Callers retain semantic
  text confirmation when no effect is appropriate.
- `community.js` calls it only after a server-confirmed current-view like change
  and pending-state cleanup. Failures, optimistic requests and stale views do
  not produce success feedback.
- Menu, theater expand/contract and opening/Claw sound icons crossfade in a fixed
  button with a 160ms transition and a maximum 1.25px decorative SVG blur.
  Reduced motion switches instantly. Card images remain unfiltered.
- The Claw canvas allows both vertical scrolling and browser pinch zoom.
- `tests/browser/interaction-motion.cjs` passes at 320, 390 and 1440px with
  isolated local account services; it covers effect ownership/lifetime, preserved
  focus and layout, reduced/hidden/page lifecycle cleanup, pending/failure/stale
  like isolation, menu state transitions and Claw pinch-zoom/icon styles.

Admin does not load customer `navigation.js`, so this helper's availability is
not claimed for admin until an explicit shared loader is added. Existing admin
confirmation text remains valid feedback. No backend semantics changed here.
