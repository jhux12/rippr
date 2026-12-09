# Gesture and spatial-continuity audit

Reviewed the homepage hero, vending station, homepage grail strip, recent-pull
strip, opening-page grails, museum gallery, pack foil, reward wheel and Claw.
Static information pages do not need invented drag or elastic interactions.
This pass uses local mocked services and makes no production account writes.

## Findings and applied fixes

- **Hero native pinch zoom and touch identity:** a trusted Chromium mobile CDP
  two-finger spread changed the hero from Signature to Daily discovery while
  visual viewport scale remained 1. The old `.hero` `touch-action:pan-y` blocked
  pinch zoom, and the touch handlers did not track a single finger. With native
  `pan-y pinch-zoom`, the same browser gesture zoomed to approximately 2.28 and
  kept the selected banner. `app.js` now tracks the touch identifier, rejects
  multiple contacts, preserves vertical-scroll intent, expires a long/stale
  gesture after 1,200ms, pauses rotation during contact, and clears contact on
  cancellation/visibility/page lifecycle changes.
- **Swipe/activation separation:** the hero previously had no following-click
  guard. A native Chromium CTA swipe did *not* produce a ghost click in the
  probe; that was not reported as a proven browser navigation bug. A synthetic
  following click demonstrated the missing defensive branch. Valid swipes now
  suppress only the following pointer-style click for up to 450ms. A fresh tap,
  keyboard/assistive click, or expired window can still activate the link.
- **Phone grail arrows:** the local 390px layout measured approximately 28×34px
  arrows and 54×32px rotation control. The mobile controls now have at least
  44px hit targets, and the heading/controls use two rows below 350px so the
  title is not squeezed into the enlarged buttons.
- The legacy `.pack-carousel` CSS also preserves pinch zoom. The current
  `.vending-machine` already overrides it with `touch-action:auto`, which
  allows native zoom; it was not incorrectly reported as blocked.

## Principle coverage and intentional distinctions

| Surface | Same-element / mask behavior | Edge behavior and decision |
| --- | --- | --- |
| Pack opening | `opening.js:205` moves the same arena into its theater with a placeholder and FLIP transform; the wrapper remains the same artwork. `opening-foil.js:47` updates a bounded torn seam and clipped foil pieces. | Foil progress is deliberately bounded 0–1. A canceled partial tear resets; extra elastic travel is optional polish, not a correctness requirement. Keep masks here because they explain the physical tear. |
| Claw | The same canvas/window progresses from machine to capsule, then contained card/sale panels. Rendering has one owned RAF and sleeps while hidden/offscreen/resting. | The mechanical rail clamps at its physical bounds. Do not move a real claw through the glass to tick a rubber-band checkbox. A short visual edge response could be a future enhancement, but is not required for payment or outcome clarity. |
| Museum | Existing display DOM nodes are reconciled and animated to their selected positions; mobile uses a short fade/translate with neighboring artwork warmed. | Gallery navigation wraps cyclically, so it has no first/last boundary to rubber-band. Swipe capture is horizontal-intent only; vertical scroll and pinch zoom are preserved. Native featured strip remains scrollable. |
| Homepage hero | Fixed-height stage and existing scenes preserve layout between banners; bounded scene warm-up avoids image flashes. | Navigation wraps cyclically. An artificial hard edge or global elastic effect would contradict its behavior. Native pinch/vertical gestures are now preserved. |
| Vending station | All packs are visible in a stable grid. A bounded cosmetic wrapper/tray transition precedes a normal link navigation and cannot purchase. | It is no longer a dragged pack carousel. No rubber-band layer is needed. Keyboard arrows/Home/End remain available. |
| Grails and recent pulls | Native horizontal strips use scroll snap and correctly bounded arrow controls; opening-page grails have keyboard arrows. | Retain browser-provided scrolling/overscroll. `overscroll-behavior-x:contain` prevents unwanted parent scroll chaining and is distinct from disabling the local elastic/glow effect. Do not stack a custom transform over native `scrollLeft`. |
| Reward wheel | The same wheel element rotates to a server-awarded prize. Reduced motion completes promptly; the animation pauses/resumes with page visibility. | Circular rotation has no edge. Rubber-band does not apply. |

## Performance and accessibility boundaries

- Preserve the existing reduced-motion guards; no global elastic or blur loop was added.
- Pack foil builds at most one bounded seam per frame and reuses its ribbon;
  reset/release cancel old animation work.
- Museum swipes suppress the subsequent click, preserve vertical motion, and
  release pointer capture on cancel/loss.
- Recent pulls use native scrolling, request-frame-coalesced measurements and
  bounded image look-ahead rather than an always-running gesture clock.
- Keyboard and explicit buttons remain alternatives to every required gesture.

## Verification

The original full-width hero fixture passed at 320/390/768/1440/1920px before
changes. `tests/browser/hero-gestures.cjs` supplies the focused post-change
trusted touch/pinch, stale/contact/click-separation and mobile target checks;
run with the project's installed Playwright/Chromium. No new dependency,
backend endpoint, payment behavior or card outcome is introduced.
