#!/usr/bin/env bash
# Run from the freshly pulled checkout in Google Cloud Shell.
set -euo pipefail
cd "$(dirname "$0")/.."
project=rippr-2b01c
region=us-central1
if ! command -v gcloud >/dev/null; then
  echo 'Run this script in Google Cloud Shell.' >&2
  exit 1
fi
node -e 'if(Number(process.versions.node.split(".")[0])<22)throw Error("Use Node 22 or newer before continuing.")'
npm ci
npm ci --prefix functions
# Use an existing gcloud account or the already-saved Firebase CLI session.
# The short-lived access token stays in a private temp file, never in output,
# command arguments, the repository or permanent gcloud credential storage.
umask 077
sync_token_file=$(mktemp)
trap 'rm -f "$sync_token_file"' EXIT
node scripts/cloud-session.mjs "$sync_token_file"
export CLOUDSDK_AUTH_ACCESS_TOKEN_FILE="$sync_token_file"
gcloud config set project "$project"
# Firebase CLI reuses its saved session or Cloud Shell default credentials.
# Recover nonsecret account switches from the deployed account function. This
# preserves live/test isolation and never replaces API keys or wallet records.
node scripts/sync-account-environment.mjs
npm run build:functions
npm run test:account-recovery
node --test tests/cloud-session.test.mjs tests/account-sync.test.mjs tests/admin-members.test.mjs
npm run build
npm run check:site
# Only the existing account/museum runtime identities receive database access.
# Browser access continues to be controlled by Firestore/Storage rules.
for function in ripprAccount ripprMuseum; do
  identity=$(gcloud functions describe "$function" --gen2 --region="$region" --project="$project" --format='value(serviceConfig.serviceAccountEmail)')
  if [[ ! "$identity" =~ ^[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+\.gserviceaccount\.com$ ]]; then
    echo "Missing or invalid runtime identity for $function; stopped." >&2
    exit 1
  fi
  gcloud projects add-iam-policy-binding "$project" --member="serviceAccount:$identity" --role=roles/datastore.user --condition=None --quiet --format=none
done
identity=$(gcloud functions describe ripprAccount --gen2 --region="$region" --project="$project" --format='value(serviceConfig.serviceAccountEmail)')
gcloud projects add-iam-policy-binding "$project" --member="serviceAccount:$identity" --role=roles/firebaseauth.viewer --condition=None --quiet --format=none
npx firebase deploy --only functions:ripprRuntime,functions:ripprAccount,functions:ripprMuseum,firestore,storage --project "$project"
node scripts/verify-account-endpoints.mjs
printf '\nCore account services, database access, rules and indexes deployed; endpoint checks passed.\n'
printf 'The frontend deploys from main through Vercel. Reload the site after that deployment finishes.\n'
printf 'Signed-in transactions still require a real user check; no customer wallet was changed by this script.\n'
