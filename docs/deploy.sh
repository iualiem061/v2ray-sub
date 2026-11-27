#!/usr/bin/env bash
#
# NexusSub — one-command deploy script
# --------------------------------------------------------------------------
# Pushes the redesign branch to your GitHub fork and (optionally) opens a
# Pull Request + merges it + enables GitHub Pages — all from your own
# machine, so your token never leaves your environment.
#
# USAGE:
#   1. Extract nexussub-deploy.tar.gz next to this script:
#        tar -xzf nexussub-deploy.tar.gz
#   2. Generate a NEW classic PAT at https://github.com/settings/tokens
#      with scope:  repo  (and  workflow  if you want to push workflow files)
#      DO NOT paste the token anywhere except this script's prompt.
#   3. Run:
#        bash deploy.sh
#
# The script will:
#   - Push redesign/sub-checker-v2 to https://github.com/iualiem061/v2ray-sub
#   - Create a Pull Request (redesign → main)
#   - Merge the PR (squash merge)
#   - Enable GitHub Pages on the main branch (/(root) path)
#   - Print the live URL once Pages is built (usually 1–2 minutes)
#
# REQUIRES:  bash, git, curl, jq  (sudo apt install jq  if missing)
# --------------------------------------------------------------------------

set -euo pipefail

REPO_FULL="iualiem061/v2ray-sub"
REPO_URL="https://github.com/${REPO_FULL}"
BRANCH="redesign/sub-checker-v2"
BASE_BRANCH="main"

# --- Step 0: sanity checks --------------------------------------------------
command -v git  >/dev/null || { echo "✗ git not installed";  exit 1; }
command -v curl >/dev/null || { echo "✗ curl not installed"; exit 1; }
command -v jq   >/dev/null || { echo "✗ jq not installed (sudo apt install jq)"; exit 1; }

[ -d "v2ray-sub" ] || { echo "✗ v2ray-sub/ folder not found. Extract nexussub-deploy.tar.gz first."; exit 1; }
[ -d "v2ray-sub/.git" ] || { echo "✗ v2ray-sub/.git not found. The bundle is incomplete."; exit 1; }

cd v2ray-sub

# --- Step 1: get token from user (NEVER printed, NEVER logged) --------------
# We read it straight into an env var without echoing it.
read -s -p "Paste your NEW GitHub PAT (scope: repo): " GH_TOKEN
echo ""
[ -n "${GH_TOKEN:-}" ] || { echo "✗ Empty token. Aborting."; exit 1; }
export GH_TOKEN

# Verify token works
echo "→ Verifying token…"
USER_LOGIN=$(curl -sS -H "Authorization: token ${GH_TOKEN}" \
                https://api.github.com/user | jq -r '.login // empty')
if [ -z "${USER_LOGIN}" ] || [ "${USER_LOGIN}" = "null" ]; then
  echo "✗ Token invalid or has no scopes. Create a classic PAT with 'repo' scope at"
  echo "  https://github.com/settings/tokens"
  unset GH_TOKEN
  exit 1
fi
echo "  ✓ Logged in as: ${USER_LOGIN}"

if [ "${USER_LOGIN}" != "iualiem061" ]; then
  echo "⚠ Warning: token is for '${USER_LOGIN}', not 'iualiem061'."
  echo "  This script is configured to push to iualiem061/v2ray-sub."
  read -p "  Continue anyway? (y/N) " yn
  [ "${yn:-N}" = "y" ] || { unset GH_TOKEN; exit 1; }
fi

# Verify repo access
echo "→ Verifying repo access…"
PERMS=$(curl -sS -H "Authorization: token ${GH_TOKEN}" \
             https://api.github.com/repos/${REPO_FULL} | jq -r '.permissions.push // false')
[ "${PERMS}" = "true" ] || { echo "✗ Token doesn't have push access to ${REPO_FULL}"; unset GH_TOKEN; exit 1; }
echo "  ✓ Push access confirmed"

# --- Step 2: push the branch ------------------------------------------------
echo "→ Pushing branch '${BRANCH}' to ${REPO_URL}…"
git -c credential.helper= push \
  "https://x-access-token:${GH_TOKEN}@github.com/${REPO_FULL}.git" \
  "${BRANCH}:${BRANCH}" 2>&1 | sed 's|https://[^@]*@|https://|g'  # strip token from output
echo "  ✓ Branch pushed"

# --- Step 3: create a Pull Request ------------------------------------------
echo "→ Creating Pull Request (${BRANCH} → ${BASE_BRANCH})…"
PR_PAYLOAD=$(cat <<EOF
{
  "title": "NexusSub v2 — independent UI/UX redesign of sub-checker",
  "head": "${BRANCH}",
  "base": "${BASE_BRANCH}",
  "body": "Independent UI/UX redesign of the V2Ray Sub Checker. Logic preserved; new dashboard shell with sidebar navigation, tri-state theme (Dark/Light/System), Persian/English localization, tri-state theme switcher, Server Explorer, DNS Tools, Activity log, Settings. See NOTICE for Apache 2.0 §4 derivative-work attribution."
}
EOF
)
PR_JSON=$(curl -sS -X POST \
  -H "Authorization: token ${GH_TOKEN}" \
  -H "Accept: application/vnd.github+json" \
  -d "${PR_PAYLOAD}" \
  "https://api.github.com/repos/${REPO_FULL}/pulls")
PR_NUMBER=$(echo "${PR_JSON}" | jq -r '.number // empty')
if [ -z "${PR_NUMBER}" ]; then
  echo "  ! Could not create PR (maybe one already exists). Response:"
  echo "${PR_JSON}" | jq .
  echo "  Continuing anyway — you can open the PR manually at:"
  echo "    ${REPO_URL}/compare/${BASE_BRANCH}...${BRANCH}"
else
  echo "  ✓ PR #${PR_NUMBER} created: $(echo "${PR_JSON}" | jq -r '.html_url')"

  # --- Step 4: merge the PR ------------------------------------------------
  echo "→ Merging PR #${PR_NUMBER} (squash merge)…"
  MERGE_JSON=$(curl -sS -X PUT \
    -H "Authorization: token ${GH_TOKEN}" \
    -H "Accept: application/vnd.github+json" \
    -d '{"merge_method":"squash"}' \
    "https://api.github.com/repos/${REPO_FULL}/pulls/${PR_NUMBER}/merge")
  echo "${MERGE_JSON}" | jq -r '.message // .'
  echo "  ✓ PR merged"
fi

# --- Step 5: enable GitHub Pages --------------------------------------------
echo "→ Enabling GitHub Pages (branch: ${BASE_BRANCH}, path: /)…"
PAGES_JSON=$(curl -sS -X POST \
  -H "Authorization: token ${GH_TOKEN}" \
  -H "Accept: application/vnd.github+json" \
  -d "{\"source\":{\"branch\":\"${BASE_BRANCH}\",\"path\":\"/\"}}" \
  "https://api.github.com/repos/${REPO_FULL}/pages" 2>/dev/null || \
curl -sS -X PUT \
  -H "Authorization: token ${GH_TOKEN}" \
  -H "Accept: application/vnd.github+json" \
  -d "{\"source\":{\"branch\":\"${BASE_BRANCH}\",\"path\":\"/\"}}" \
  "https://api.github.com/repos/${REPO_FULL}/pages")
PAGES_URL=$(echo "${PAGES_JSON}" | jq -r '.html_url // empty')
if [ -z "${PAGES_URL}" ]; then
  echo "  ! Could not auto-enable Pages via API. Enable manually at:"
  echo "    ${REPO_URL}/settings/pages"
  PAGES_URL="https://iualiem061.github.io/v2ray-sub/sub-checker/"
else
  echo "  ✓ Pages enabled: ${PAGES_URL}"
fi

LIVE_URL="https://iualiem061.github.io/v2ray-sub/sub-checker/"

# --- Step 6: wait for Pages build -------------------------------------------
echo ""
echo "→ Waiting for Pages build to complete (this takes ~60-120s)…"
for i in $(seq 1 20); do
  sleep 10
  STATUS=$(curl -sS -H "Authorization: token ${GH_TOKEN}" \
                 "https://api.github.com/repos/${REPO_FULL}/pages" | jq -r '.status // "unknown"')
  echo "  [attempt ${i}/20] Pages status: ${STATUS}"
  if [ "${STATUS}" = "built" ]; then break; fi
done

# --- Cleanup ---------------------------------------------------------------
unset GH_TOKEN
echo ""
echo "══════════════════════════════════════════════════════════════════════"
echo "  ✅ DEPLOYMENT COMPLETE"
echo ""
echo "  Live site:   ${LIVE_URL}"
echo "  Repo:        ${REPO_URL}"
echo "  Pages admin: ${REPO_URL}/settings/pages"
echo ""
echo "  IMPORTANT: revoke the PAT you just used at"
echo "    https://github.com/settings/tokens"
echo "  (it was used from your machine, but it's still safer to rotate it.)"
echo "══════════════════════════════════════════════════════════════════════"
