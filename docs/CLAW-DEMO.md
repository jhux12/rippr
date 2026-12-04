# The Claw practice demo

Open `/claw` (or `/claw.html`) to test the arcade concept. This standalone page has
no sign-in requirement, wallet calls, purchases, inventory writes or persistent
rewards. Cards are illustrative practice artwork bundled with the site.

## Play

Drag inside the glass, drag the joystick, hold the direction buttons, or use
arrow keys / WASD to position the claw. Press **Drop Claw** (or Space when the
machine is focused). A capsule within the claw's reach is lifted and delivered
to the chute; an empty position produces a miss. Press **Open capsule** to see
the practice card, then **Back to the machine** to play again. Reset refills the
machine, including during a drop. Sound starts muted and has its own toggle.

The six capsule colors correspond to the displayed rarity key. Actual capsule
positions decide catches; there is no hidden rarity or financial reward roll.
A small sphere solver settles the practice capsules, while the grab follows a
controlled animated grip. This is a prototype rather than a full rigid-body
simulation or a production prize economy.

## Implementation

`src/claw.js` uses a locally bundled, pinned Three.js version. The cabinet and
responsive controls are in `claw.html` / `claw.css`; capsule layout, collisions
and targeting are in `src/claw-model.js`. Only these demo files and deployment
routing/build configuration were added; existing pack openings stay separate.

Rendering stops while idle, offscreen or hidden. Pixel density and shadow maps
are capped, textures are cached, refill resources are disposed, and timing uses
one owned animation frame loop with a fixed-step capsule solver. Reduced-motion
preferences shorten the sequence. Browsers without WebGL show a readable
fallback instead of an unusable enabled game.

## Verify and publish

```sh
npm ci
npm run build
npm run test:claw
npm run check:site
```

Browser verification requires Chromium with WebGL (the fixture also supports
SwiftShader). `CHROMIUM_PATH=/usr/bin/chromium` can select a system browser.
The test is isolated to local fixtures and blocks external/account APIs.

Vercel's normal frontend deployment builds the route from `main`. Firebase
Hosting also has `/claw` routing if that host is used. No Functions, Firestore
Rules, indexes, secrets or Firebase data migration are needed for this demo.
