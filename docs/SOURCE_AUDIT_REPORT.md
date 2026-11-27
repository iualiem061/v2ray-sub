# Source Audit Report — V2Ray Sub Checker (iualiem061/v2ray-sub)

**Audit date:** 2026-11-22
**Audited commit:** `f3125d1` (`main`, "chore: clean dead subscription links / refresh counts")
**Auditor role:** Senior Frontend Engineer / Software Architect
**Audit scope:** Full review of `sub-checker/index.html`, `scripts/clean_readme.py`, `README.md`, `LICENSE`, GitHub Actions workflow, and integration with the three reference design projects.
**Backup status:** ✅ Physical backup at `/home/z/my-project/v2ray-sub-backup-main/` + git tag `pre-redesign-snapshot` + branch `redesign/sub-checker-v2`.

---

## 1. Repository Inventory

| Path | Bytes | Lines | Purpose |
|---|---:|---:|---|
| `sub-checker/index.html` | 81,701 | 1,157 | Single-file app (HTML + CSS + JS, no external deps) |
| `sub-checker/og-image.png` | 81,097 | — | 1200×630 PNG for OpenGraph/Twitter cards |
| `scripts/clean_readme.py` | 17,046 | 449 | GitHub-Actions cleaner that prunes dead subscription links |
| `README.md` | ~120,242 | 1,439 | 1,122 subscription links aggregated from 112 GitHub repos |
| `LICENSE` | 11,357 | 202 | Standard Apache 2.0 text (boilerplate appendix, **no copyright owner filled in**) |
| `.github/workflows/clean-subs.yml` | — | 51 | Nightly + on-push workflow running `clean_readme.py` |
| `.github/sub-health.json` | 3 | 1 | Empty `{}` — strike-counter state for the cleaner |
| `NOTICE` | — | — | **Does not exist** (Apache 2.0 §4(d) NOTICE recommendation not satisfied) |

**No `checker-server.js` file exists in the repo**, despite being mentioned in the UI (`api_hint` string). See §J.

---

## 2. Technology Stack

- **HTML5** semantic structure (`<header>`, `<main>`, `<section>`, `<dialog>`)
- **CSS3**: custom properties, `color-mix()`, `backdrop-filter`, `clamp()`, CSS grid/flex, `dvh`/`env(safe-area-inset-*)`
- **Vanilla JavaScript (ES2020+)**: `async/await`, `URL.createObjectURL`, `AbortSignal.timeout`, `Intl.NumberFormat`, native `Worker` via Blob URL
- **No bundler, no framework, no npm dependencies, no CDN libraries**
- **One external CSS fetch**: Vazirmatn font from Google Fonts (Persian mode only, loaded lazily)
- **One external JSON fetch**: `api.github.com/repos/...` for star count (cached 1 hour in localStorage)
- **One external DoH fetch**: `cloudflare-dns.com/dns-query` for DNS resolution
- Compatible with GitHub Pages (static only, no server needed)

---

## 3. Deep Audit — Section by Section

### A. HTML Structure (lines 220–320)

Layout:
```
<body>
  <main>
    <header> brand, GitHub star, Contribute menu, Language, Home, Theme
    <section id="list">
      stats (5 cards), progress bar, toolbar (run/search/sort/dns/purge/copy/add/removed + chips),
      virtualized list (#vl > #win), empty-state message
    <section id="detail" hidden>  ← shown when a sub is opened
      detail header (host/path/status + actions), detail stats (4 cards),
      detail progress bar, detail toolbar (test/chips/search/protocol),
      test-note panel, virtualized detail list (#dvl > #dwin)
  <div id="menu">     ← floating popup menu (copy/download actions)
  <dialog id="dAdd">    ← add links modal
  <dialog id="dRem">    ← removed-links modal (restore/copy/download README)
  <dialog id="dConfirm"> ← generic confirmation modal
  <dialog id="dCopy">    ← clipboard fallback (execCommand)
  <div id="nudge">     ← "give it a star" banner
  <div id="toast">     ← transient notifications
```

Localization hooks: `data-i18n`, `data-i18n-ph`, `data-i18n-title`, `data-i18n-aria`.
`<noscript>` fallback message in English + Persian.

### B. CSS Design System (lines 37–218)

Tokens (CSS custom properties on `:root` and `:root[data-theme=dark]`):

| Token | Light | Dark |
|---|---|---|
| `--bg` | `#f3f5fb` | `#0a0f1e` |
| `--panel` | `#fff` | `#121a2f` |
| `--panel2` | `#f7f8fc` | `#0e1527` |
| `--ink` | `#0f172a` | `#e8edf8` |
| `--muted` | `#64748b` | `#8d9ab6` |
| `--line` | `#e3e8f2` | `#1f2a45` |
| `--accent` | `#4f46e5` | `#818cf8` |
| `--accent2` | `#0ea5e9` | `#38bdf8` |
| `--ok` | `#15803d` | `#34d399` |
| `--bad` | `#dc2626` | `#f87171` |
| `--warn` | `#b45309` | `#fbbf24` |

- Auto dark mode via `@media(prefers-color-scheme:dark)` overriding `:root:not([data-theme=light])`
- Manual override via `data-theme` attribute on `<html>`
- System font stack for LTR, Vazirmatn for `html[lang=fa]`
- Sticky toolbar with `backdrop-filter: blur(12px)` glass effect
- Responsive breakpoints at `max-width: 480px` and `max-width: 380px`
- `prefers-reduced-motion` honored (disables spinners and transitions)

### C. JavaScript State Management (lines 748–751)

Module-pattern single IIFE, no exports. Main-thread state:
- `items[]` — array of subscription objects
- `byUrl` — Map for O(1) lookup by URL
- `vis[]` — current filtered+sorted view
- `removed` — Set of removed URLs (persisted)
- `extras` — Array of user-added URLs (persisted)
- `T` — test-runner state (`null` when idle)
- `D` — detail-view state (current item, filter, query, protocol, token)
- `running`, `stopReq` — concurrency-control flags
- `filter` — current chip filter
- `dnsOn` — DNS toggle
- `listY` — scroll position to restore after returning from detail
- `lang` — current language

LocalStorage keys (all wrapped in `ls.get(k, d)` / `ls.set(k, v)` with try/catch):
- `sc_lang`, `sc_theme`, `sc_dns`, `sc_removed`, `sc_extra`, `sc_nudge`, `sc_stars`
- **No version prefix** — schema changes will be lossy. Risk to flag.

### D. Subscription Loader (lines 604, 810–826, 1153–1154)

```js
const README = 'https://raw.githubusercontent.com/mehdirzfx/v2ray-sub/main/README.md';
```
⚠️ **Hardcoded upstream URL** — must be changed to `iualiem061/v2ray-sub` (or a configurable const) after redesign.

- `addLinks(list)` — trims `#fragment`, validates `^https?://\S+$`, dedupes against `byUrl` and `removed`, pushes a stub item (`status:'pending'`).
- `toFetchUrl(u)` — rewrites `github.com/USER/REPO/raw/...` and `github.com/USER/REPO/blob/...` URLs to `raw.githubusercontent.com/USER/REPO/...` so they are CORS-friendly.
- `parseReadme(md)` — extracts every URL line inside ```fenced code blocks``` (regex `/```[^\n]*\n([\s\S]*?)```/g`).
- On boot: load `extras` from localStorage → render → fetch README → parse → append → render. README fetch failure sets `loadState='fail'` and shows a manual-add hint.

### E. Subscription Parser (Worker, lines 324–442)

`extract(text, depth=0)` dispatches by content shape:

| Detected kind | Trigger | Handler |
|---|---|---|
| `empty` | trimmed text is empty | — |
| `html` | starts with `<!doctype`/`<html`/`<?xml` | returns no configs |
| `plain` | contains any `vmess://`, `vless://`, … link | `scanLinks(t)` |
| `json` | starts with `[` or `{` and parses | `walk(JSON.parse(t))` recursively finds server/address objects |
| `clash` | matches `^\s*proxies\s*:` | `parseClash(t)` (custom YAML-ish parser, supports `- {a: b, c: d}` and indented `- key: val` forms) |
| `base64` | pure base64 of length ≥16 | recursive `extract(b64dec(z), depth+1)` up to depth 2 |
| `unknown` | none of the above | returns no configs |

`parseLink(raw)` parses a single URI:
- Splits scheme, body, `#fragment` (URL-decoded as name)
- Scheme normalization: `hy2`→`hysteria2`, `wg`→`wireguard`, `socks`→`socks5`, anything starting with `naive`→`naive`
- VMess: `b64dec(body)` → JSON `{add, port, id, net, tls, sni, …}`
- SSR: `b64dec(body).split(':')` — host:port:…:pass
- SS: split auth@host:port, decode auth if base64, validate method against `SS_CIPHERS` set (40+ ciphers)
- Others: regex `^([^@]*)@host:port` + URLSearchParams for query (`type`, `security`, `sni`, `peer`, …)

`objCfg(o, pp, strict)` converts a JSON/YAML object into a normalized config:
- `proto` from `o.type || o.protocol || pp`; normalized via `shadowsocks→ss`, `hy2→hysteria2`, `wg→wireguard`, `socks→socks5`
- In strict mode, rejects unknown protocols
- Extracts `host = server||address||peer||host`, `port = port||server_port`, `id = uuid||id||password||private_key||privatekey||psk`
- Detects `net` (network/transport), `sec` (tls), `sni`, `udp` (based on protocol or net=kcp/quic)

### F. Protocol Detection

Recognized protocols (set `KNOWN`):
`vmess, vless, trojan, ss, ssr, hysteria, hysteria2, tuic, wireguard, socks, socks5, anytls, juicity, snell, mieru, naive`

UDP protocols (set `UDP`): `hysteria2, hysteria, tuic, wireguard, juicity`

### G. HTTP Fetch & Response Handling (Worker `check(m)`, lines 522–548)

```js
fetch(m.fetchUrl, { cache:'no-store', signal:AbortSignal.timeout(15000) })
```
- Up to 2 attempts with 700ms backoff
- Status 5xx or 429 → retry
- Status 4xx (other) → `status='dead'`, `note='HTTP '+code`
- `socket.gaierror` with NXDOMAIN → `dead`, note `'DNS'`
- `TimeoutError` / `AbortError` → `dead`, note `'timeout'`
- Network refused / TLS error → `dead`, note `'network'`
- HTTP fetch from an HTTPS page on an `http://` URL → `status='skip'`, note `'HTTP'` (mixed-content block)
- If primary fetch throws and `e.name==='TypeError'` (CORS/Network), retries with `mode:'no-cors'`; if that resolves, `status='opaque'`, `note='CORS'` (browser cannot read body)

### H. Config Validation (Worker `mk()`, lines 341–353)

Per-config issue codes pushed onto `c.issues`:

| Code | Trigger |
|---|---|
| `addr_empty` | host missing |
| `addr_local` | `localhost`, `127.x`, `::1`, `0.0.0.0` |
| `addr_private` | RFC1918 IPv4 or fc/fd/fe80:: IPv6 |
| `addr_bad` | neither valid IP nor valid domain |
| `port_bad` | not 1–65535 |
| `uuid_bad` | vless/vmess without valid UUID |
| `pass_empty` | trojan/ss/hy2/tuic/etc. without password |
| `ss_method` | ss cipher not in `SS_CIPHERS` |
| `struct_partial` | ssr decode produced <6 fields |
| `struct_bad` | try/catch fallback |
| `proto_unknown` | objCfg strict mode rejected proto |
| `vmess_net` | vmess `net` not in `NETS = {tcp, ws, grpc, kcp, quic, http, h2, raw}` |

`isValid(c)` = `c.issues.length === 0 && dns.get(c.host) !== 'bad'`

`grade(it)` (subscription-level):
- 0 configs + html kind → `invalid` (note `html`)
- 0 configs + unknown kind → `invalid` (note `unknown`)
- 0 configs otherwise → `empty`
- 0 valid configs → `invalid` (note `allbad`)
- valid/total < 0.5 → `weak` (note `bad:N`)
- else → `alive`

### I. DNS Checker (Worker, lines 498–521)

Uses Cloudflare DNS-over-HTTPS (DoH):
```
GET https://cloudflare-dns.com/dns-query?name={host}&type={A|AAAA}
Headers: { accept: 'application/dns-json' }
Timeout: 8000ms
```
- Resolves both A and AAAA for each unique host
- `Status===3` (NXDOMAIN) → `dns.set(h, 'bad')`
- `Status===0` with answer of type 1 (A) or 28 (AAAA) → `'ok'`
- Other statuses or fetch throw → `'err'`
- IPs are auto-marked `'ip'` (skipped, considered valid)
- Concurrency cap of 6 parallel hosts via a worker-pool pattern

### J. "External Checker Server" — DISCREPANCY

The UI exposes a hint string `api_hint`:
> "Run checker-server.js on your computer (node checker-server.js) and keep this address."

**However:**
- No `checker-server.js` file exists anywhere in the repository
- The `call()` function on the main thread (line 746) does NOT do HTTP — it posts a message to an in-page Web Worker created from a Blob URL
- The "real config test" path (`tinit` → `tstep` → `pingHP` → `once`, lines 443–474, 576–593) uses `fetch(\`https://${host}:${port}/generate_204\`, { mode:'no-cors' })` to gauge reachability
- This is HTTP-level reachability from the browser, **not** TCP/TLS handshake, **not** ICMP ping
- `mode:'no-cors'` returns an opaque response — the script only checks "did fetch resolve in time", not "did the server actually respond 200"

**Verdict:** The hint text is leftover from an earlier architecture. The actual feature is "HTTP reachability probe, limited by browser CORS rules". The redesign must either:
- (a) Update the hint text to honestly describe what's happening, OR
- (b) Actually wire up a configurable external checker server URL field (additional scope)

I recommend (a) for the first redesign pass and flagging (b) as future work.

### K. Search & Filtering (lines 852–863)

List view:
- Search: matches `i.url.toLowerCase().includes(q)`
- Filter chips: `all`, `alive`, `problem` (dead+empty+invalid), `weak`, `opaque`
- Detail view has its own filter set: `all`, `alive`, `dead`, `none` (untested)
- Detail search matches `c.name + ' ' + c.host`
- Detail protocol filter (`<select id="dp">`) — populated from `it.protos` counts

### L. Sorting (lines 859–861)

| Option | Comparator |
|---|---|
| `default` | insertion order |
| `cfg` (Most configs) | `b.valid - a.valid` |
| `ms` (Fastest) | `a.ms - b.ms`, nulls sorted to end |
| `st` (Problems first) | by `ORD` map: `dead=0, invalid=1, empty=2, weak=3, opaque=4, skip=5, pending=6, checking=7, alive=8` |

### M. Virtualized List (lines 115, 880–887, 1000–1019)

- Container `#vl` is a positioned div with `height = vis.length * RH` (RH=54px)
- Window `#win` is absolutely positioned, transformed via `translateY(start * RH)`
- `paint()` renders `Math.ceil(innerHeight / RH) + 10` rows starting at `Math.floor((scrollY - top) / RH) - 4`
- Triggered via `paintSched()` → `requestAnimationFrame(paint)` on `scroll` (passive) and `resize`
- Detail view has its own virtualizer (`detLoad`, DRH=52) that also calls into the worker (`t:'list'`) to fetch only the visible slice of configs

### N. Deleted Subscription Manager (lines 842–846, 952–976)

- `removed` Set → persisted as `sc_removed` (array)
- `removeItems(list)` — adds to `removed`, removes from `items`/`byUrl`/`extras`, posts `t:'drop'` to worker to free memory
- `cleanReadme()` — re-parses the cached README text, removes lines that match `removed`, returns `{text, dropped}`
- Modal `#dRem` shows: removed list with per-item restore, "Restore all", "Copy links", "Clear list" (with confirm), "Copy new README", "Download README", "Edit on GitHub"
- Edit link points to **upstream** (`mehdirzfx/v2ray-sub/edit/main/README.md`) — must be repointed after redesign

### O. LocalStorage

| Key | Type | Default | Purpose |
|---|---|---|---|
| `sc_lang` | string | `'en'` | UI language |
| `sc_theme` | string | (system) | `'dark'` or `'light'` |
| `sc_dns` | boolean | `false` | DNS check enabled |
| `sc_removed` | array | `[]` | URLs the user removed |
| `sc_extra` | array | `[]` | URLs the user added manually |
| `sc_nudge` | boolean | `false` | Hide star-nudge banner |
| `sc_stars` | `{n,t}` | `null` | Cached star count + timestamp (1h TTL) |

**Risk:** No version prefix. If the schema changes (e.g. `sc_removed` becomes an object), old data will be parsed with the wrong shape. Mitigation: add a `sc_v` version key and migration helpers in the redesign.

### P. Persian/English Localization (lines 612–674)

- `I18N = { en: {…}, fa: {…} }` with ~80 string keys per language
- `tr(k, p)` — looks up `I18N[lang][k] ?? I18N.en[k] ?? k`, then substitutes `{x}` placeholders from `p`
- `nf(n)` — `Number(n).toLocaleString(lang==='fa' ? 'fa-IR' : 'en-US')` (Persian digits when fa)
- `applyLang()` — sets `<html lang dir>`, walks all `[data-i18n]`, `[data-i18n-ph]`, `[data-i18n-title]`, `[data-i18n-aria]` elements and re-renders the dynamic button labels
- Vazirmatn loaded lazily from `fonts.googleapis.com` when switching to fa
- Toggle button `#lang` swaps between `fa` and `en`, no page reload

### Q. Theme Management (lines 734–739)

- `eff()` returns `document.documentElement.dataset.theme || (matchMedia dark ? 'dark' : 'light')`
- `#theme` button toggles between dark/light only — **no third "System" option in the UI** (the prompt requires one)
- `prefers-color-scheme:dark` listener updates the icon if the user hasn't manually overridden

### R. Export & Copy Operations (lines 755–780, 929–937, 1082–1091)

- `copyText(t, msg)` — `navigator.clipboard.writeText` then toast; falls back to `askCopy` modal with `document.execCommand('copy')` for non-secure contexts
- `download(text, name)` — `Blob` + `URL.createObjectURL` + synthetic `<a download>` click + revoke after 1s
- List-view copy menu (`#copy`): Healthy / Problematic / All / Current View — each with copy + download buttons and live counts
- Detail-view copy menu (`#dcopy`): Alive / Dead / All / View raw configs — calls worker `t:'raws'` to fetch raw lines

### S. Event Handling (lines 914–978, 1063–1115)

- **Delegated** click on `#win` (list) and `#dwin` (detail) — uses `data-a` action attribute
- Per-element `onclick` for header buttons, toolbar, dialogs
- `hashchange` → `route()` — handles `#v=URL` for detail-view deep-linking (back button works)
- `scroll` (passive) and `resize` → `paintSched()` (list) or `detSched()` (detail) via `requestAnimationFrame`
- Menu auto-close on outside click (document-level listener) and Escape key
- `dialog` close handlers: click on backdrop closes; `[data-close]` buttons close
- All dialogs use `showModal()` (native modal API)

### T. GitHub README Integration (lines 604, 611, 729, 1142–1148)

Hardcoded upstream URLs:
| Line | Reference | Purpose |
|---:|---|---|
| 10 | `<meta name="author" content="Mehdi Rezaei Far">` | Author metadata |
| 13 | `mehdirzfx.github.io/v2ray-sub/sub-checker/` | Canonical URL |
| 19 | same | `og:url` |
| 20 | same + `og-image.png` | `og:image` |
| 30 | same + `og-image.png` | `twitter:image` |
| 32 | JSON-LD: author name + github URL + `isBasedOn` URL | Structured data |
| 226 | `github.com/mehdirzfx/v2ray-sub` | Star button |
| 297 | `github.com/mehdirzfx/v2ray-sub/edit/main/README.md` | Edit README link |
| 317 | `github.com/mehdirzfx/v2ray-sub` | Star nudge |
| 604 | `raw.githubusercontent.com/mehdirzfx/v2ray-sub/main/README.md` | README source |
| 611 | `github.com/mehdirzfx/v2ray-sub` | REPO constant (contribute menu) |
| 729 | `api.github.com/repos/mehdirzfx/v2ray-sub` | Star count fetch |

**Total: 11 hardcoded upstream references** + meta author tag. All must be repointed to `iualiem061` (or replaced with neutral text) during branding cleanup.

---

## 4. Reference Design Repositories

### NOC Dashboard (`pateldeep3385/noc-dashboard`)
- **License:** MIT ✅
- **Stack:** React 18 + Recharts + Tailwind + Google Fonts (Cormorant Garamond, Inter, JetBrains Mono)
- **Layout:** 4 KPI cards (bandwidth, devices, alerts, uptime) + bandwidth chart + alerts panel + device matrix + protocol traffic + regional distribution
- **Files:** `src/noc-dashboard.jsx` (~2500 lines, single component), `public/index.html`, `src/index.css`
- **Adopt:** KPI card hierarchy, status matrix visual language, real-time chart pattern (BUT we must NOT import Recharts — vanilla alternative needed)
- **Reject:** React component structure (incompatible with vanilla stack)

### PasarGuard (`PasarGuard/panel`)
- **License:** **AGPL-3.0** ⚠️ — Strong copyleft. **We must NOT copy any code from this repo** without relicensing our entire derivative under AGPL-3.0 (incompatible with the user's Apache-2.0 inherited license).
- **Stack:** Python + React + TypeScript, has a `dashboard/` folder (full contents not browsable from the README alone)
- **Adopt:** Structural inspiration only — sidebar pattern, settings layout, table conventions, modal patterns
- **Reject:** All actual source code. The redesign will reimplement these patterns from scratch in vanilla JS under the Apache-2.0 license of the original.

### Multidash / Dashral (`hasralgana/multidash`)
- **License:** MIT ✅ (now archived; renamed to `dashral`)
- **Stack:** Next.js + React 19 + Tailwind v4 + shadcn/ui + Radix UI + Recharts + Tanstack Table (Turborepo monorepo)
- **Adopt:** Design-token system, dark/light/system mode tri-state, accessible component contracts
- **Reject:** React/Next.js component implementations (incompatible with vanilla stack)

### Synthesis Strategy
All three references are React-based. The original Sub Checker is vanilla JS. The user's prompt forbids converting to React without technical justification — and there is none (vanilla JS handles the existing workload fine). Therefore:

- **Visual inspiration** ✅ from all three
- **Code** ❌ from none of them — reimplementation in vanilla JS
- **License obligations:** Apache-2.0 (inherited from original) + MIT-style attribution for design inspiration in `NOTICE`. AGPL-3.0 PasarGuard code is **excluded entirely** from the derivative.

---

## 5. Functional Inventory (to be preserved)

| # | Feature | Source location |
|---:|---|---|
| 1 | Fetch README subscription list | line 1153 |
| 2 | Manual add (single or multi-line) | `#dAdd`, line 945 |
| 3 | Check subscription status | `checkItem`, line 827 |
| 4 | Status classification (alive/weak/empty/invalid/opaque/dead/skip) | `grade`, line 478 |
| 5 | Empty/unreadable/invalid detection | `extract`, line 428 |
| 6 | Config counting (total + valid) | `summary`, line 491 |
| 7 | Protocol detection (vmess/vless/trojan/ss/ssr/hy2/tuic/wg/socks5/anytls/juicity/snell/mieru/naive) | `KNOWN`, `parseLink` |
| 8 | Config structural validation | `mk`, line 341 |
| 9 | Status filter chips | `#chips`, line 925 |
| 10 | Search | `#q`, line 927 |
| 11 | Sort (default/cfg/ms/st) | `#sort`, line 927 |
| 12 | Recheck single item | `data-a="check"`, line 919 |
| 13 | Remove single item | `data-a="more"` → Remove, line 922 |
| 14 | Bulk purge broken | `#purge`, line 938 |
| 15 | Restore removed | `#dRem`, line 968 |
| 16 | Restore all | `#remAll`, line 972 |
| 17 | Clear removed list (with confirm) | `#remClear`, line 976 |
| 18 | Copy list (subsets) | `#copy`, line 929 |
| 19 | Export list as .txt | download buttons in menu |
| 20 | DNS check toggle | `#dnsOn`, line 928 |
| 21 | Per-domain DNS check | `ddns` button, `runDns`, line 1071 |
| 22 | Real config reachability test (HTTP-limited) | `runTest`, line 1100 |
| 23 | Stop/resume test | `T.stop` flag, line 1101 |
| 24 | Language toggle (fa/en) | `#lang`, line 1135 |
| 25 | Theme toggle (dark/light) | `#theme`, line 737 |
| 26 | Persist settings/state | `ls.get/set`, line 680 |
| 27 | Virtualized list rendering | `paint`, line 880 |
| 28 | Virtualized detail rendering | `detLoad`, line 1001 |
| 29 | Detail view with hash routing | `route`, line 1058 |
| 30 | Copy/download cleaned README | `#rdCopy`, `#rdDl`, line 974–975 |
| 31 | Contribute menu (suggest/report/PR/issues/repo) | `#contrib`, line 1141 |
| 32 | Star count badge (cached 1h) | line 726–731 |
| 33 | Star nudge banner | `#nudge`, line 840 |
| 34 | Toast notifications | `toast`, line 754 |
| 35 | Confirmation dialogs | `askConfirm`, line 758 |
| 36 | Clipboard fallback | `askCopy`, line 772 |

---

## 6. Issues, Risks & Open Questions

| Severity | Issue | Mitigation |
|---|---|---|
| **HIGH** | 11 hardcoded upstream URLs + author meta — branding must be replaced | Repoint to `iualiem061` and remove personal author metadata |
| **HIGH** | `api_hint` text references a `checker-server.js` file that does not exist | Update hint text to honestly describe the in-browser HTTP probe, or actually build the optional external server |
| **HIGH** | No `NOTICE` file — Apache-2.0 §4(d) requires preserving NOTICE if present; original repo doesn't have one so this is informational, but we should add one for our derivative | Add `NOTICE` file documenting original copyright + our modifications + third-party design inspiration credits |
| **MED** | LocalStorage keys have no schema version — future migrations will be lossy | Prefix with `sc_v2_*` and add a one-time migration from old keys |
| **MED** | `prefers-color-scheme` listener only updates icon, doesn't auto-switch theme if user hasn't explicitly chosen — but UI has no "System" mode | Add a tri-state theme switcher (Dark/Light/System) per the spec |
| **MED** | The "real config test" only does `mode:'no-cors'` HTTP reachability — it cannot test TCP/TLS handshake, ICMP ping, or UDP | Label results honestly as "HTTP reachability" in the redesigned UI; add an "Unknown" state for ambiguous results |
| **MED** | Star count fetch hits `api.github.com/repos/mehdirzfx/...` — after repointing to `iualiem061`, the fork has 0 stars initially (correct, just visually empty) | Acceptable; the badge will hide the count when 0 |
| **LOW** | No CSP meta tag | Add a strict CSP in the new index.html |
| **LOW** | No `<html lang>` set server-side — the applyLang() function sets it at runtime, but the initial HTML ships with `lang="en" dir="ltr"` | Acceptable for first paint; mirror the original behavior |
| **LOW** | og-image.png is the original branded image | Replace with a neutral branded image, or remove OG image tags until a new one is designed |
| **LOW** | `clean_readme.py` references `https://github.com/mehdirzfx/v2ray-sub/edit/main/README.md` via the README itself — actually it doesn't, but the README.md content (links to badges) references mehdirzfx | Update README.md badges to point to `iualiem061` (preserves the 1122 source-repo credits per the spec) |

---

## 7. Open Decisions (require user input before implementation)

The following cannot be safely decided unilaterally and will be asked in the next message:

1. **New product name** — "Sub Checker" is generic and not personally-identifying; the spec calls the design system "NEXUS NETWORK CONTROL" but doesn't specify a public product name.
2. **Author/copyright holder** for the new NOTICE/LICENSE appendix and JSON-LD `author` field.
3. **Deployment URL** for canonical/OG metadata (presumed `https://iualiem061.github.io/v2ray-sub/sub-checker/`).
4. **Default UI language** at first visit (current default is `en`).
5. **README.md strategy** — keep the inherited 1,122 links (preserves the 112 source-repo credits per the spec) vs. start from a curated subset.
6. **File structure** — keep the single-file `index.html` (easier deploy) vs. split into `index.html` + `app.css` + `app.js` + `worker.js` (easier maintenance, still 100% GitHub Pages-compatible).

---

## 8. Recommended Implementation Plan (high level)

Phases C–L from the prompt will be executed in this order:

1. **C. Design Architecture** — produce a NEXUS NETWORK CONTROL design-system spec (color tokens, typography scale, spacing scale, shadow tokens, motion tokens, component inventory).
2. **D. Design System Implementation** — write `tokens.css`, `base.css`, `components.css` (or a single `<style>` block) using CSS custom properties with a tri-state theme.
3. **E. Dashboard Layout** — header + collapsible sidebar + main content area; mobile drawer/bottom-nav.
4. **F. Subscription Manager UI** — preserve all 36 functional items from §5; redesign visuals only.
5. **G. Server Explorer** — derive from real parsed `it.configs` only (host/port/proto/status); no fabricated country/ping columns.
6. **H. DNS Tools, Deleted Links, Activity, Settings** — wire to real data; Settings panel for theme/lang/DNS/clear-data.
7. **I. Responsive Optimization** — test at 360/390/430/768/1024/1440.
8. **J. Functional Regression Testing** — the 25-item checklist from the prompt, executed against the redesigned build.
9. **K. Performance & Security Review** — XSS sanitization audit, AbortController usage, concurrency limits, LocalStorage versioning.
10. **L. Final Delivery** — new `sub-checker/` tree + this audit report + test report + deployment instructions, all bundled in `/home/z/my-project/download/`.

---

*End of Source Audit Report. The implementation will not begin until the user answers the questions in §7.*
