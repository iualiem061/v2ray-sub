# NexusSub — Single-File GitHub Web Editor Deploy

You chose option 3: a single HTML file with everything inline (CSS + JS + Worker via Blob URL). You can paste this file directly into GitHub's web editor — **no terminal, no git, no token needed**.

**File to use:** [nexussub-single-file.html](/home/z/my-project/download/nexussub-single-file.html) (160 KB, 4,480 lines)

---

## Steps to deploy via GitHub Web UI

### 1. Open the file in a text editor

Download `nexussub-single-file.html` and open it in any text editor:
- **VS Code** (recommended for large files)
- **Sublime Text**
- **Notepad++** (Windows)
- **TextEdit** (macOS — use "Make Plain Text" first if needed)
- **gedit / Kate** (Linux)

Select **all** the content (`Ctrl+A` / `Cmd+A`) and **copy** it (`Ctrl+C` / `Cmd+C`).

### 2. Open GitHub's file editor

Go to your repository's `sub-checker/index.html` file:

**https://github.com/iualiem061/v2ray-sub/edit/main/sub-checker/index.html**

> If GitHub says the file doesn't exist on `main`, use this URL instead to create it:
> **https://github.com/iualiem061/v2ray-sub/new/main/sub-checker**

> If the `sub-checker/` folder doesn't exist yet, GitHub will offer to create it when you type the path in the "Name your file" field.

### 3. Replace the existing content

- Click inside the editor
- Select all existing content (`Ctrl+A` / `Cmd+A`)
- **Paste** the new single-file content (`Ctrl+V` / `Cmd+V`)

GitHub's web editor has a ~5 MB limit for file content. Our single-file is **160 KB** — well under the limit.

### 4. Commit the change

Scroll down to the "Commit changes" section:
- **Commit message:** `feat: NexusSub v2 — single-file redesign of sub-checker`
- **Description (optional):** `Independent UI/UX redesign. Apache 2.0 — see NOTICE for attribution.`
- Choose **"Commit directly to the `main` branch"** (recommended — single-file means there's no benefit to a feature branch)
- Click **"Commit changes"**

### 5. Enable GitHub Pages (if not already enabled)

1. Go to **https://github.com/iualiem061/v2ray-sub/settings/pages**
2. Under **"Build and deployment"**:
   - **Source:** Deploy from a branch
   - **Branch:** `main` / `/(root)`
3. Click **Save**

If Pages was already enabled, skip this step.

### 6. Wait 1–2 minutes for the build

Visit **https://github.com/iualiem061/v2ray-sub/deployments** to see the build status. Once it says "Built" or "Active":

### 7. Visit your live site

🌐 **https://iualiem061.github.io/v2ray-sub/sub-checker/**

You should see:
- Persian (RTL) UI by default
- Sidebar with "۱٬۱۲۲" subscriptions in the badge
- All 7 views working (Overview, Subscriptions, Server Explorer, DNS Tools, Deleted Links, Activity, Settings)
- Theme toggle (Dark/Light/System) in the header
- Language toggle (FA/EN) in the header

---

## What's in the single file?

| Section | Lines | Purpose |
|---|---:|---|
| `<head>` | ~80 | Meta tags, OpenGraph, JSON-LD, theme-flash-prevention inline script |
| `<style>` block | ~720 | NEXUS NETWORK CONTROL design system |
| `<body>` HTML | ~280 | App shell (sidebar + header + main), 7 views, 3 modals, menu, toast |
| `<script>` block | ~3,400 | Inline app.js + inline worker.js (as `workerMain` function, loaded via Blob URL) |
| **Total** | 4,480 | 160 KB |

The Worker is created via `new Worker(URL.createObjectURL(new Blob(['('+workerMain.toString()+')'])))` — this is the same approach the original `mehdirzfx/v2ray-sub` used, so it works on any static host including GitHub Pages and `file://`.

---

## What is NOT in the single file (and why)

The single-file approach skips these to keep things simple. They are still in the [multi-file bundle](nexussub-deploy.tar.gz) if you want to deploy them later:

| File | Why it's separate |
|---|---|
| `sub-checker/styles.css` | Already inlined as `<style>` |
| `sub-checker/worker.js` | Already inlined as `workerMain()` function |
| `sub-checker/app.js` | Already inlined as `<script>` |
| `sub-checker/index.legacy.html` | Reference copy of the original — no need to deploy |
| `sub-checker/og-image.png` | OG image. Optional; the single-file HTML doesn't reference any `og:image` URL. |
| `NOTICE` | Apache 2.0 §4 attribution. **You should still commit this separately** — see below. |
| `README.md` | The 1,222 subscription links live here. The app fetches them from `raw.githubusercontent.com/iualiem061/v2ray-sub/main/README.md`. **Do NOT replace README.md with the single-file HTML.** |

### Optional: also commit the NOTICE file

To fully comply with Apache 2.0 §4 (derivative work attribution), you should also add the `NOTICE` file to your repo. It's a small text file (~98 lines) and takes 30 seconds:

1. Open **https://github.com/iualiem061/v2ray-sub/new/main**
2. Name the file `NOTICE` (no extension)
3. Open [NOTICE](/home/z/my-project/v2ray-sub/NOTICE) from this delivery, copy all content, paste into the editor
4. Commit with message `docs: add NOTICE for Apache 2.0 §4 attribution`

### Optional: update README.md header

The README.md in your repo currently still has the upstream's header (badge URLs pointing to `mehdirzfx`, etc.). The redesigned README.md header is in [this delivery](/home/z/my-project/v2ray-sub/README.md) (just the first ~30 lines changed; the 1,222 subscription links + 112 source-repo credits are preserved verbatim).

To update:
1. Open **https://github.com/iualiem061/v2ray-sub/edit/main/README.md**
2. Replace ONLY the first 30 lines (down to and including the `## Live demo` section) with the corresponding lines from [the new README](/home/z/my-project/v2ray-sub/README.md)
3. **DO NOT touch the rest of the file** (lines 31 onwards contain the 1,222 subscription links and must stay intact)
4. Commit with message `docs: update README header for NexusSub`

---

## Troubleshooting

### The file is too big to paste
- The GitHub web editor limit is 25 MB; our file is 160 KB. This should never be an issue.
- If your browser is slow pasting, try a different browser (Chrome/Firefox handle large pastes better than Safari).

### After paste, GitHub shows "syntax error" or red highlights
- This is just GitHub's editor highlighting; it doesn't block commits. Click "Commit changes" anyway.

### After deploy, the page shows "404 — There isn't a GitHub Pages site here"
- Pages hasn't finished building yet. Wait 2 minutes and refresh.
- Or visit https://github.com/iualiem061/v2ray-sub/settings/pages to verify the source is `main` / `/(root)`.

### After deploy, the page loads but subscriptions show "0"
- This means the README.md in your repo doesn't have the subscription links, OR the URL is wrong.
- The app fetches from: `https://raw.githubusercontent.com/iualiem061/v2ray-sub/main/README.md`
- Verify this URL returns the README content (should be ~120 KB of text with `https://raw.githubusercontent.com/...` links inside ```code blocks```).

### The "Start check" button doesn't do anything
- Open browser DevTools (F12) → Console tab. If you see "Worker construction failed", your browser is blocking Blob URL workers. Try a different browser (Chrome/Firefox/Edge all support this).

### The detail view (clicking a sub) doesn't open
- Verify hash routing works: the URL should change to `index.html#v=https%3A%2F%2F...`. If not, check Console for JS errors.

### Theme toggle doesn't persist across reloads
- localStorage might be disabled. Open DevTools → Application → Local Storage → check if `nx_theme` is set after clicking the toggle.

---

## Verify everything works

After deployment, run through this checklist:

- [ ] Page loads at https://iualiem061.github.io/v2ray-sub/sub-checker/
- [ ] Title shows "NexusSub — بررسی لینک‌های ساب V2Ray" (Persian, RTL)
- [ ] Sidebar shows "۱٬۱۲۲" subscriptions badge
- [ ] Click "Subscriptions" in sidebar → list of subs appears
- [ ] Click any sub row → detail view opens (URL changes to `#v=...`)
- [ ] Click "Server Explorer" → shows aggregated configs (after running a check)
- [ ] Click "DNS Tools" → enter "github.com" → click Resolve → shows A record IP
- [ ] Click "Settings" → theme chips and language chips work
- [ ] Click theme button in header → cycles Dark → Light → System
- [ ] Click language button in header → switches between فارسی and English
- [ ] Open DevTools → Console → no errors

If all of the above pass, your deployment is complete. 🎉
