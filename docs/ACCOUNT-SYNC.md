# Core account sync

Run `bash scripts/sync-account-services.sh` from a fresh main checkout in Google Cloud Shell. The script targets only `rippr-2b01c` and `us-central1` and stops on the first failed stage.

It reuses the existing Cloud Shell identity and Firebase CLI/default credentials without running interactive login commands; installs locked dependencies; copies the currently deployed account mode and nonsecret account switches into the project environment file; rebuilds shared Functions modules and browser assets; runs recovery, account, live-mode and monitoring tests; and checks the static site. Runtime/account mode disagreement stops the script before changing local configuration. Node 22 or later is required.

The existing `ripprAccount` and `ripprMuseum` runtime service identities are given `roles/datastore.user` on this project so the Admin SDK can access account records. The account runtime also receives `roles/firebaseauth.viewer` for owner-only email/phone member lookup. Browser rules remain enforced. The script deploys `ripprRuntime`, `ripprAccount`, `ripprMuseum`, Firestore rules/index definitions and Storage rules. It does not redeploy Stripe, email or Shippo functions, request new provider keys, alter their secrets, change tax settings, reset accounts, reconcile balances or change existing payment settings. API keys are never copied from environment metadata or printed.

Final checks POST unsigned read requests from the production browser Origin to runtime/account/museum endpoints, requiring a valid runtime mode, browser CORS headers and correct authentication rejection. These checks do not create users or account records. They verify reachability/configuration, not an authenticated purchase; a real signed-in user check is still required. Index construction can continue after the deployment command finishes. Frontend builds are deployed through the existing Vercel integration from main.

Tracked local Cloud Shell edits should be stashed before pulling. Keep the stash as a backup; do not reapply an older generated Firebase bundle over the new build.
