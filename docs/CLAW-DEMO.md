# The Claw practice demo

Open `/claw` (or `/claw.html`) for a free practice arcade. This standalone page
has no sign-in requirement, wallet calls, purchases, inventory writes or
persistent rewards. Cards are illustrative practice artwork bundled with the site.

## Play

The cabinet starts with 35 closed gray capsules in a shallow pile. Hold **Left** or **Right**, or
use the left/right arrow keys / A / D, to steer. Press **Drop Claw** (or Space
when the machine is focused). Its depth carriage approaches the reachable
capsule in that column, grips it and carries it to the clear prize outlet.

Tap or click a capsule before dropping to give it a small bounce and roll.
It can bump neighboring capsules; their positions and existing contents are
preserved. With the machine focused, **M** nudges the capsule beneath the claw.
Vertical swipes scroll the page; dragging or holding does not mix the balls.
Taps are ignored while the claw or rarity reveal is running.

After the capsule drops into the chute, the same glass display becomes a large
capsule stage. A gray Common capsule drops in. If the caught capsule has a
higher rarity, it drops completely out of view, then drops back in with the next
rarity color. This repeats in order through Uncommon, Rare, Epic, Ultra rare
and Legendary, stopping at the caught capsule's tier. These steps disclose the
existing result; they do not reroll or change the item.

Only after the final landing can the user **Tap to open**. The capsule splits
and shows the practice card. **Back to the machine** returns to the remaining
pile. Reset refills the machine at any point, including while dropping or
revealing. Sound starts muted and has its own toggle. The opened counter counts
a capsule once even if its card is viewed again.

## Implementation

`src/claw.js` uses locally bundled Three.js. The cabinet and responsive controls
are in `claw.html` / `claw.css`; capsule geometry, collision constraints and
targeting are in `src/claw-model.js`. Practice capsules are simulated spheres;
the animated grip and carriage use controlled movements, rather than a full
rigid-body claw simulation.

The shallow gray pile uses two reusable InstancedMesh batches, with no card art
or rarity colors exposed in the cabinet. The pile settles before first paint;
reset reuses the GPU buffers. A reused raycaster identifies the visible capsule
under a qualified click/tap. Bounded impulses, neighbor contact and friction
move the balls, then their simulation and rendering return to sleep. Raycast
bounds refresh as capsules roll. The claw follows a moving target vertically
and rejects a grab if the ball falls outside its reach. A second small scene shares the same renderer and
canvas for the large rarity capsule, preserving display dimensions. Artwork
loads only when the final capsule is tapped.

One owned animation clock drives the complete grab and rarity sequence.
Rendering stops while idle, offscreen or hidden; reduced motion shortens each
step while preserving the rarity order. Explicit offscreen activation brings
the stage into view. Reset and page-return behavior are covered by browser
checks. Browsers without WebGL get a readable fallback and disabled controls.
Existing pack openings and account flows remain separate.

## Verify and publish

```sh
npm ci
npm run build
npm run test:claw
npm run check:site
```

Browser checks require Chromium with WebGL (the fixture supports SwiftShader).
`CHROMIUM_PATH=/usr/bin/chromium` selects a system browser. `CLAW_WIDTHS=390`
runs a focused phone pass. Tests use local fixtures and block external/account
APIs. Coverage includes four widths, physical catches, mouse/touch nudges, native swipe scrolling,
ignored drags/blank taps, neighbor collisions, keyboard mixing, only horizontal controls,
Common and Legendary endpoints, every intermediate exit/re-entry, final tap
locking, unchanged stage size, no premature artwork loads, resets, focus,
visibility/page return, offscreen activation, GPU stability and WebGL fallback.

Vercel's normal frontend deployment builds from `main`. Firebase Hosting also
has `/claw` routing if used. No Functions, Firestore Rules, indexes, secrets or
Firebase data migration are needed for this demo.
