# Interaction latency audit notes

Scope: source audit of customer and admin async actions at commit 78d5d46, plus a local held-response reproduction of the tracking refresh race. No live API calls or production data changes. This is a feedback/state audit, not a claim that server completion or actual painting takes less than 400 ms.

Doherty threshold here means acknowledge input immediately (aim about 100 ms), preserve context while waiting, and provide truthful completion/retry states. Firebase, Stripe and carrier requests can exceed 400 ms; showing success or changing balances early would be the wrong response.

## Findings

1. **P2, confirmed: tracking refresh has two independent owners.** `order-tracking.js:47-48` disables Refresh while account refresh/request loading runs. `shipping-checkout.js:13` independently starts `syncTracking`, without a pending flag or participating in the first handler's lock. When account reads finish before the carrier response, the first handler re-enables Refresh while the carrier call is unresolved. A second click can then launch another carrier sync. A local VM reproduction using the actual two source handlers and held carrier promises confirmed two `syncTracking` calls. Account refresh also emits `walletchange` (which calls `load`) before `refresh()` explicitly calls `load` again. Recommended fix: one coordinator/lock with a `Refreshing tracking…` state spanning carrier sync and final display refresh, preserving auth/request generation checks.

2. **P2, clear but visually incomplete pending feedback.** Profile sell confirmation and profile editing (`profile.js:121-136`) synchronously disable the submit button and block repeat actions, but keep the old button label and expose no `aria-busy`/pending status in the active dialog. Add `Selling…`/`Saving…` plus a form/dialog busy state and restore labels in `finally`. Success must remain after the server response.

3. **P2, silent support sub-actions.** Main Contact submission has `Sending…` (`contact-support.js:22`). Reply and screenshot loading (`:15-16`) only lock controls, leaving the old conversation/status text until completion. Give these operations a short pending status (`Sending reply…`, `Loading attachment…`) and form/region busy semantics. Busy guards and identity generation checks already exist.

4. **P2, silent phone-change operation.** Settings saves, email confirmation and profile image upload give immediate status (`account-settings.js:38,45,49,56,70`). Phone-change submit (`:75`) only disables controls and clears the error until SMS/verification returns. Add Sending/Verifying button text and `aria-busy`, restoring by `phoneStage` in `finally`. Keep server/auth success verification.

5. **P2, admin bulk work needs a task/progress label.** `admin/library-admin.js:35-41` disables the region and sets `aria-busy`, but clears both status lines before awaiting. Saved-library loads (`:53-60`), selected import preview (`:249-256`) and selected market-value fetch (`:204-219`) can leave disabled UI without a visible active-task label through several network batches. Search/provider-price browsing is better: `:119-142` renders pending prices, counts completed lookups, and offers Stop. Reuse that pattern for selected price/import batches; do not imply percent complete without known totals. Pack Save (`admin/admin.js:293-310`) and Spark settings load/save (`admin/rewards-admin.js:14-16,30-33`) also have locks but no visible Saving/Loading label until completion.

6. **Measured-risk opportunity, not a quick UI fix: mutation receipts wait for a whole account refresh.** `account-state.js:98-101` awaits `refresh()` after a successful mutation; `refresh()` (`:23-46`) fetches snapshot plus already-loaded inventory ranges. Pack opening waits for this wrapper (`opening.js:473`), and the Claw explicitly waits for refresh after validating its saved award (`src/claw-account.js:79-88`). This adds a second read stage before animation starts, especially with large loaded inventories. A future optimization could present a validated award receipt while refreshing canonical account state in the background, but it must preserve wallet/version/actionability safety. Do not remove this synchronisation casually or invent an optimistic financial balance.

## What already works

| Flow | Immediate acknowledgement and safety |
| --- | --- |
| Phone sign-in | `auth.js:63-74,125,141`: Sending/Verifying labels, disabled controls, busy form/button, cooldown and duplicate guards before first await. |
| Stripe funding | `navigation.js:272-305`: input/button lock and Opening secure Checkout status before request. Redirect is validated; no credit claimed early. |
| Stripe return | `stripe-return.js:37-55`: Confirming/Waiting states; credit text only after authenticated server reports credited; bounded polling and manual retry. |
| Pack purchase | `opening.js:463-484`: synchronous purchasing state/disabled controls/Opening status; award and expansion follow canonical response; auth/session guard. |
| Claw purchase/sell | `src/claw.js:119-137`, `src/claw-account.js:60-96`, `src/claw-paid-ui.js:25-53`: immediate checking state, saved operation intent, single request and same-receipt retry; animation starts after validated award. |
| Shipping address/rates/payment | `shipping-request.js:17-27,38-49,58-70`: specific Checking/Calculating/Processing labels, independent request tickets, duplicate locks, payment receipt checked before navigation/queue result. |
| Spark spin/welcome | `rewards.js:9-12`: redeeming state before server await; spin animation follows real saved prize; pending intent retained for recovery. Welcome disables and shows Spinning during request (specific Claiming label would be clearer). |
| Settings | Most writes set Saving/Uploading/Confirming status before request and guard the active identity. |
| Community likes | `community.js:64-87`: immediate reversible optimistic like with pending token, disable, confirmed result or rollback; appropriate nonfinancial optimism. |
| Admin payment review/promotions | `admin/payments-admin.js:17-38`, `admin/promotions.js:3`: guarded busy states and specific Loading/Verifying messages. |

No unverified financial success or premature balance-credit grant was found in the inspected critical flows.

## Applied follow-up

The tracking coordinator, profile/support/phone busy labels and identity guards,
admin library task/count labels, admin pack/Spark Saving/Loading statuses, and
specific welcome Claiming copy are now implemented. Held-response browser tests
verify immediate acknowledgement and single-flight tracking through the final
canonical reload. Financial receipt/refresh ordering was retained.
