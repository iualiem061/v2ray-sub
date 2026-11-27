# NexusSub — One-Command Deploy Guide

Your GitHub token was **auto-revoked by GitHub's Secret Scanning** because it was shared in plaintext chat. This is GitHub's automatic security measure and cannot be bypassed — any token shared in chat will be revoked within seconds.

This guide walks you through deploying NexusSub to your GitHub Pages from **your own machine**, so your new token never leaves your environment.

---

## What you need

1. The `nexussub-deploy.tar.gz` bundle (next to this file)
2. The `deploy.sh` script (next to this file)
3. A NEW GitHub Personal Access Token (classic) with scope **`repo`**
   - Generate at: https://github.com/settings/tokens
   - Click "Generate new token (classic)"
   - Tick **`repo`** (full control of private repositories) — this covers public repos too
   - Optionally also tick **`workflow`** if you want to push workflow files
   - Click "Generate token" and copy it
4. Tools installed: `git`, `curl`, `jq`
   - Linux: `sudo apt install git curl jq`
   - macOS: `brew install jq`

---

## Steps

### 1. Extract the bundle

```bash
# In any folder you own (e.g. ~/Downloads):
tar -xzf nexussub-deploy.tar.gz
```

This creates a `v2ray-sub/` folder containing the complete redesigned project, with git history intact.

### 2. Run the deploy script

```bash
bash deploy.sh
```

The script will:
1. Ask you to paste your NEW PAT (it will NOT be echoed to the terminal)
2. Verify the token works and has push access to `iualiem061/v2ray-sub`
3. Push the `redesign/sub-checker-v2` branch to your repo
4. Create a Pull Request (`redesign/sub-checker-v2` → `main`)
5. Merge the PR (squash merge)
6. Enable GitHub Pages on the `main` branch, root path
7. Wait for the Pages build to finish (~60–120 seconds)
8. Print the live URL

### 3. Visit your live site

Once the script finishes, your site will be live at:

**https://iualiem061.github.io/v2ray-sub/sub-checker/**

### 4. Revoke the PAT you just used

Even though the token stayed on your machine, it's good practice to rotate it after use:

https://github.com/settings/tokens → click "Delete" next to the PAT

---

## What if the script fails?

### "Token invalid or has no scopes"
Your PAT is missing the `repo` scope. Regenerate with `repo` ticked.

### "Token doesn't have push access to iualiem061/v2ray-sub"
Either:
- The token is for a different GitHub account, OR
- `iualiem061/v2ray-sub` is private and your token doesn't have access

### "Could not auto-enable Pages via API"
This happens if Pages was already enabled. Visit https://github.com/iualiem061/v2ray-sub/settings/pages and verify the source is `main` branch, `/(root)` path.

### "Pages status: building" never finishes
GitHub Pages can sometimes take up to 5 minutes for the first build. Visit https://github.com/iualiem061/v2ray-sub/deployments to see build status.

### Branch push fails with "already exists"
The branch already exists on the remote. Run:
```bash
cd v2ray-sub
git push --force-with-lease origin redesign/sub-checker-v2
```

---

## Manual alternative (if the script doesn't work for you)

If you prefer to do each step manually:

```bash
# 1. Extract
tar -xzf nexussub-deploy.tar.gz
cd v2ray-sub

# 2. Set your token in an env var (don't paste it on the command line)
read -s GH_TOKEN
export GH_TOKEN

# 3. Push the branch
git push "https://x-access-token:${GH_TOKEN}@github.com/iualiem061/v2ray-sub.git" \
  redesign/sub-checker-v2:redesign/sub-checker-v2

# 4. Open a PR in your browser
open "https://github.com/iualiem061/v2ray-sub/compare/main...redesign/sub-checker-v2"
# (or visit the URL above and click "Create pull request")

# 5. Merge the PR via the GitHub web UI

# 6. Enable Pages: Settings → Pages → Source: Deploy from a branch → Branch: main / root

# 7. After ~1-2 minutes, visit:
#    https://iualiem061.github.io/v2ray-sub/sub-checker/

# 8. Unset the token
unset GH_TOKEN
```

---

## Verification

After the site is live, verify these things work:

1. **Loads in Persian (RTL)** by default — title should be "NexusSub — بررسی لینک‌های ساب V2Ray"
2. **Sidebar shows "۱٬۱۲۲" subscriptions** (1,222 in Persian digits)
3. **Click through all 7 sidebar views** — each renders without errors
4. **Toggle theme** (Dark → Light → System) — applies without page reload
5. **Toggle language** (FA ↔ EN) — switches text direction without page reload
6. **Open browser DevTools → Console** — should be empty (no errors)

If anything looks broken, run the site locally first to compare:
```bash
cd v2ray-sub
python3 -m http.server 8765
# Visit http://localhost:8765/sub-checker/
```

---

## What's in the bundle

| Path | Purpose |
|---|---|
| `v2ray-sub/sub-checker/index.html` | HTML structure + critical inline CSS |
| `v2ray-sub/sub-checker/styles.css` | NEXUS NETWORK CONTROL design system (~700 lines) |
| `v2ray-sub/sub-checker/worker.js` | Web Worker (fetch + parse + DNS + reachability) |
| `v2ray-sub/sub-checker/app.js` | Main-thread JS + dashboard layer (~2000 lines) |
| `v2ray-sub/sub-checker/index.legacy.html` | Original file preserved for reference |
| `v2ray-sub/sub-checker/og-image.png` | OG image (kept; can be replaced later) |
| `v2ray-sub/NOTICE` | Apache 2.0 §4 derivative-work attribution |
| `v2ray-sub/LICENSE` | Apache 2.0 (unchanged) |
| `v2ray-sub/README.md` | Updated header + preserved 1,222 subscription links |
| `v2ray-sub/scripts/clean_readme.py` | GitHub Actions cleaner (unchanged) |
| `v2ray-sub/.github/workflows/clean-subs.yml` | Nightly workflow (unchanged) |
| `v2ray-sub/.github/sub-health.json` | Strike-counter state (unchanged) |
| `v2ray-sub/.git/` | Git history (preserves the redesign branch + pre-redesign-snapshot tag) |

Total bundle size: ~370 KB compressed.

---

## Need help?

If anything goes wrong, send me (in chat):
- The exact error message from `deploy.sh`
- The output of `git log --oneline -5` from inside the `v2ray-sub/` folder
- The output of `curl -s https://api.github.com/repos/iualiem061/v2ray-sub | jq '{default_branch, fork, has_pages}'`

I'll diagnose without needing your token.
