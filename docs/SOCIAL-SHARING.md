# Link previews

The public site uses a 1200 × 630 JPEG at
`https://www.rippr.gg/assets/social/rippr-share-2026-12.jpg` for text-message and
social link previews. The image is public and needs no account or JavaScript.

`scripts/social-preview.mjs` adds Open Graph and Twitter large-image tags to the
built HTML of the home page, `/landing`, packs, The Claw, community museums and
public information pages. Each page keeps its title and uses a relevant social description. The
home preview describes Pokémon packs, keeping cards, selling for site credit
and requesting shipping. Account, authentication, payment-result and admin pages
keep their existing head content and access behavior.

Run `npm run build` to include the metadata and image in `dist/`. The build checks
that the JPEG exists; share-preview tags are already in the HTML a crawler
receives. No Firebase Functions or rules deployment is required for this change.

Messaging apps cache link previews independently. A previously shared message
may keep its old thumbnail after deployment; send a new message to check the new
preview. Future artwork changes should use a new image filename and update
`shareImage` so image caches can distinguish the new file.
