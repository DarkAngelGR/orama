# Phase 3 Sign-off — Antigravity

**Verdict: APPROVE WITH CHANGES**

`SPEC.md` faithfully reflects `TALLY.md` (top bar, white 4 px ring + moat with zero tile scale, warm-ink OLED palette, ≥22 px readable text, captioned tiles, single-zone Home + debounced `1280×720` aperture, Movie/Show Detail layouts, right Player drawer, Step 0 split). Visual quality and 10-foot hierarchy in `mock-final.html` are strong. Five targeted spec fixes are needed before Step 0 / branching:

## Required Changes

### 1. BLOCKING — `§6 Step 0` & `§5` (`-webkit-mask-image` already in `app.css`)
`app/css/app.css` lines 702–704 use `-webkit-mask-image` on `.tracks-list.more-up/.more-down`. If `tools/test-chrome68.mjs` bans `mask-image` in Step 0, Step 0's own test run will fail on `player.css`.
- **Replace `§6 Step 0` item 4 with:**
  > 4. Replace the 5 existing flex `gap` uses with margins (same pixels) and remove the 3 `-webkit-mask-image` rules on `.tracks-list` (Area C replaces the drawer list). Add `tools/test-chrome68.mjs`.

### 2. BLOCKING — `§2` Crumb vs. `player` and `server-settings`
Player has its own OSD top band and must not paint a permanent `← Back · <origin>` crumb over video (`mock-final.html` omits it). `ServerSettingsScreen` (`server-settings`) and `ServerPicker` (`picker`) are also pushed screens.
- **Replace `§2` D-pad rule 4 with:**
  > 4. Pushed non-player screens (`detail`, `info`, `person`, `catalog`, `browse`, `kids`, `downloads`, `updates`, `server-settings`, `picker`, plus `users`/`login` when pushed) have no bar and show `← Back · <origin>` at (80, 40), `--fs-label`, `--text-2`, not focusable, plus the clock on `detail`/`info`/`person`/`catalog`/`browse`. `player` has neither bar nor crumb.

### 3. BLOCKING — `§4` & `§6` Contracts (`Rail` Libraries picker, `season.js`, `browse.js`)
`ui/rail.js` currently has no `Picker`, `browse.js` mounts `Rail`, and `ui/season.js` queries `.rail-mark` (`syncHat`) and `.hero-art` (`syncSnow`).
- **Append to `§6` Contracts:**
  > - `Rail` (Area A) owns its internal Libraries `Picker` (handling `picker-open` / `onKey` inside `rail.js`) and calls `onActivate({ id:'section', section })`. Area A mounts `Rail` in `settings.js` and `server.js`; Area B removes `Rail` from `browse.js` (uses `mountCrumb`).
  > - `Rail` keeps `.rail-mark` on the brand mark and `HeroArt` keeps `.hero-art` alongside `.aperture` (or A updates `ui/season.js` in integration) so `season.js` snow/hat/lights stay intact and lights clear `.topbar`.

### 4. Non-blocking — `§3` Detail (Show 20+ seasons, card focus, below-fold rows)
`§7` tests 20+ seasons, which exceed `y=164..1040` (11 rows at stride 80). Also `detail.js` has `Cast`, `Collection` (movies), `Extras`, no `More like this` row.
- **Amend `§3` Detail — movie / episode:**
  > Right from the last action → card's first **focusable** row; Down from actions or last card row → body scrolls (`translateY`) to Collection → Cast (176 round, 2-line caption) → Extras (preserving `detail.js` rows).
- **Amend `§3` Detail — show / season:**
  > Season list x=80, w=400, clipped to `y=164..1040` and scrolled (`translateY`) for 20+ seasons... Down from actions or last card row → episodes section. Down past the last episode → Cast → Extras.

### 5. Non-blocking — `§3` Library, Search, Player, Server real-code details
- **Library (`§3`):** Bump poster grid to `216×324`, stride `252 × 386` (or `200×300`, stride `256`) so column 7 reaches `x≈1808–1816` instead of leaving a 136 px void before the letter column at `x=1856`; let `Grid` take `captionH` (`32` Library/Browse, `64` Watchlist) with `.grid` clipped from `x=72` (`80 - 8`).
- **Search (`§3`):** Focused `.field` must use the `.ring` element (with moat), not a `box-shadow` without moat as in `mock-final.html`.
- **Player (`§3`):** Keep `Timing` in Subtitles gated to `isSidecarText(subStream)`, and omit `Chapters` pill / `Audio` pill when empty.
- **Server (`§3`):** Preserve `actions_enabled` gating (`Update all` hidden when read-only), read-only notice row, and `offlineRows()` (`Try again`, `Server settings`).

## Answers to Open Questions
1. **Libraries tab vs. up to 3 direct tabs:** Keep **1 `Libraries` picker tab** (`TALLY.md` majority). Adding 3 library tabs (~8 tabs total) collides with the right-hand scan status pill at 1080p; showing `"Movies ▾"` on the active library screen gives context without crowding.
2. **Home slate height:** Keep the **2-line summary slate (`h=300`)**. Fitting two full rows (`395 + 452 = 847 px`) plus the `96 px` bar would leave only `137 px` for the entire slate; Row 0 full + Row 1 peeking `~161 px` of tiles is the right balance.
3. **`--bg #000` vs. `#07080A`:** **`#000000`**. With `--surface` at `#191B1F` and `--surface-2` at `#262A30`, surfaces separate cleanly while giving true OLED black behind the `1280×720` aperture.
4. **Detail `Right`-into-card / `Down`-to-extras:** **Yes**, keep both. `Right` keeps pre-play readiness visible next to `Play`, `Left` returns to the triggering button, and `Down` cleanly reveals Cast/Extras/Episodes.
5. **Builders & cross-reviewers:** **Approve** `A = Antigravity`, `B = Codex`, `C = Claude`, with reviews `A ← Codex`, `B ← Claude`, `C ← Antigravity`.
