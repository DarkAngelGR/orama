# Orama redesign: SPEC (rev 2, after sign-off)
Drafted by Claude from `TALLY.md`, the proposals and critiques; revised after `signoff-codex.md` and
`signoff-antigravity.md` (both APPROVE WITH CHANGES). Tags: **[Cl]** Claude, **[Cx]** Codex, **[Ag]**
Antigravity, **[new]** added here. Mockup: `team/mock-final.html` (keys 1–7). Canvas 1920×1080, CSS px.
Sign-off: Codex ☑ (with changes, applied) Antigravity ☑ (with changes, applied). See changelog at end.

## 1. Tokens (`app/css/tokens.css`)
```css
:root {
  /* colour */
  --bg:#000000;  --surface:#191B1F;  --surface-2:#262A30;      /* surfaces visibly above base [Cl+Ag] */
  --control:rgba(255,255,255,.14);   /* unfocused control over art */
  --line:rgba(255,255,255,.12);
  --text:#F3F1EC; --text-2:rgba(243,241,236,.74); --text-3:rgba(243,241,236,.56);  /* -3 only ≥22px */
  --focus:#FFFFFF; --on-focus:#0B0C0E; --moat:rgba(0,0,0,.62);
  --gold:#F5C451; --gold-ink:#1A1406; --gold-deep:#8A6410;   /* mark, progress, current state only */
  --ok:#6FD3B0; --warn:#FFA94D; --danger:#FF5C72;            /* always paired with a word */
  /* type: Manrope 500/600/700/800 (400 dropped at integration) */
  --font:'Manrope','SamsungOneUI',sans-serif;
  --fs-display:80px; --fs-h1:56px; --fs-h2:44px; --fs-h3:30px;
  --fs-body-l:28px; --fs-body:26px; --fs-label:22px; --fs-micro:20px;
  /* space */
  --sp-1:8px; --sp-2:12px; --sp-3:16px; --sp-4:24px; --sp-5:32px; --sp-6:48px; --sp-7:64px; --sp-8:96px;
  --safe-x:80px; --bar-h:96px; --tile-gap:32px;
  /* radii */
  --r-tile:12px; --r-control:16px; --r-chip:10px; --r-card:20px;
  /* focus */
  --ring-w:4px; --ring-out:8px;   /* 4 moat + 4 white outside the frame, +2 px outer shadow = 10 px */
  /* motion */
  --ease:cubic-bezier(.2,.8,.2,1); --ease-even:cubic-bezier(.25,.1,.25,1);
  --t-ring:120ms; --t-track:240ms; --t-track-fast:100ms; --t-sheet-in:200ms; --t-sheet-out:160ms;
  --t-screen:180ms; --t-art:320ms; --art-rest:250ms;
}
html.xmas { --gold:#E5484D; --pine:#2F9E6B; }   /* focus stays white */
```
`--bg` is `#000000` in the redesign. Until integration it is declared as `--rd-bg` (§6 Step 0) because
legacy `--bg` stays `#07080A`.

| Type token | size / line-height | weight | use |
|---|---|---|---|
| display | 80 / 1.0, −0.03em | 800 | slate + detail title when no logo (max 2 lines on detail, 1 on Home) |
| h1 | 56 / 1.05 | 800 | Library, Settings, Server, Who's watching |
| h2 | 44 / 1.1 | 700 | player title, drawer/sheet titles, cards |
| h3 | 30 / 40 | 700 | row titles, episode titles |
| body-l | 28 / 1.45 | 500 | summaries |
| body | 26 / 36 | 600 | buttons, tabs, meta line, settings rows |
| label | 22 / 30 | 600 | captions, chips, badges, times, help (floor for anything that must be read) |
| micro | 20 / 28, caps, +0.14em | 700 | section labels only |
`font-variant-numeric: tabular-nums` on clocks, times, counts, progress labels.

**Gold [Cx].** Gold is reserved for the mark, progress and current state. Badges (counts, "Request",
"On Watchlist") use `--surface` with `--text` at ≥22 px. The player Skip pill uses white fill only
while it owns OK and a neutral fill (`--control`, `--text`) otherwise.

**Focus (settled).** Tiles/cards/avatars/fields: a `.ring` element positioned `--ring-out` outside the
frame, `border:4px solid var(--focus)`, `border-radius:calc(frame radius + 8px)`,
`box-shadow:inset 0 0 0 4px var(--moat), 0 0 0 2px var(--moat)` (static, never animated). No scale,
no `outline`. Clip containers leave 10 px around the first/last frame, or the ring is drawn inside the
frame at a clip edge. The ring encloses the key target within one frame, moving with the row/grid
track where possible. Controls (btn, tab, pill, opt, settings row, picker row): `--focus` fill +
`--on-focus` text, no scale. A selected/on state keeps its mark while focused (gold ✓ or bar turns
`--gold-deep`). Visible shelves keep full opacity. Only one focus look on screen: while a sheet,
drawer or the bar owns keys, the screen behind drops its look (`.picker-open`, `.rail-open`).
Colour changes on focus are instant **[Cx]**; the ring *moves* (grid/list) in `--t-ring`.

**Motion.** transform/opacity only. Row/grid track `--t-track` with `--ease-even`, `--t-track-fast`
under `html.fast`. Sheets/drawers slide `translateX`. Screen enter: opacity + 20 px rise in
`--t-screen`. Art crossfade `--t-art` after focus rests `--art-rest`; never while `html.fast`.
Everything is 0 under `html.no-motion`.

## 2. Shell
**Top bar** `.rail.topbar` (Ag geometry, Cx labels). On Home, Library, Search, Watchlist, Settings,
Server. Box `0,0 → 1920×96`, on a static 1920×160 gradient layer (`rgba(0,0,0,.72)`→0). Contents
vertically centred at y=48:
- x=80: gold double-chevron mark 44×44, keeps class `.rail-mark` (Santa hat via `season.js`), not focusable.
- x=160: tabs, each 56 high, padding 0 24, `--fs-body`/600, `margin-right:8px` (no `gap`).
  Order **Home · Libraries · Search · Watchlist · Settings · Server** (Server only when
  `mediadash.shownNow()`, with the existing status dot). Unfocused: `--text-2`, no fill.
  Current destination: `--text` + 4 px gold underline 24 px wide, centred at y=84. Focused: white fill.
- On a library, the Libraries tab shows its name + ▾ ("Movies ▾") when it fits. Library and profile
  names ellipsize and the status pill is width-bounded, so every destination label and the profile
  stay visible at 1920 px, including with Server present **[Cx]**.
- Right, from x=1840 leftwards: clock (`--fs-body`, `--text-2`) · profile pill (40 px avatar,
  name `--fs-label`, "Kids" chip in kids mode; focusable) · status pill (scan/download spinner +
  text, not focusable). Only the passive clock may fade after 2 min idle; the profile stays visible.
- **Libraries** opens the bar's own Picker (right sheet) listing every library section;
  Collections/Playlists stay inside each library's Filter as today.

**D-pad and activation rules (shell) [Cx+Ag].**
1. Screens keep their local pickers first and call `openRail()` at the specified Up boundary (Home:
   first row; Library/Watchlist: header controls; Search: the field, only outside active IME
   editing; Settings: first category; Server: header actions). Left at column 0 is a dead end.
2. In the bar: Left/Right move (no wrap), OK activates, Down or Back restores content by key.
3. Rail (A) owns Libraries and profile activation. Libraries OK opens Rail's Picker even when already
   in a library, focused on the active section; Rail handles picker keys before bar keys. Cancel, or
   reselecting the current section, restores focus to the Libraries tab.
4. One top-level destination above Home: stack is `Home → [one destination] → pushed screens`.
   Reselecting the current destination restores its content (no re-push). A lazy destination is
   resolved before it replaces the top-level route; stale loads are discarded. Back on a top-level
   destination returns to Home; Back on Home asks "Exit Orama?" (unchanged). Profile pushes Who's
   watching over the current screen.
5. Pushed non-player screens (`detail`, `info`, `person`, `catalog`, `browse`, `kids`, `downloads`,
   `updates`, `server-settings`, `picker`, plus `users`/`login` when pushed) have no bar and show
   `← Back · <origin>` at (80, 40), `--fs-label`, `--text-2`, not focusable, plus the clock on
   `detail`/`info`/`person`/`catalog`/`browse`. Root screens with no origin hide the crumb.
   `player` has neither bar nor crumb **[Ag]**.
6. Back order everywhere: cancel edit/IME → close sheet/drawer/picker → leave bar → pop screen.

**Focus-restore contract [Cx].** Exactly one owner of keys. Each screen keeps `{zone, key}` for its
focus (row id + item `ratingKey`, season key + episode key, settings group id + row label, etc.).
Restored on: Back to the screen, picker close (to the opener), bar exit, async refresh. If the key is
gone: nearest surviving sibling in the zone, else the zone's first item, else the next zone down.
Pickers open on the selected row. Passive things (slate, aperture, toasts, status pill, crumb, clock)
never take focus. Held keys never queue work (input.js unchanged).

## 3. Screens
**Home** (B) — no hero buttons.
- Start on the first Continue Watching tile, or the first available row if CW is absent. Keep the
  "OK on Continue Watching" setting. On the first redesign launch, before new sign-in or setup
  writes, preserve an explicit saved choice. If the choice is unset and Orama data from a prior
  launch exists, save Open the page, including for signed-out upgrades. With empty storage, default
  to Resume. Record migration completion and save both choices explicitly when changed. The OK hint is generated from the tile's
  actual action, including Join, scheduled, request and download tiles **[Cx]**.
- Hold OK (TileMenu) on eligible titles gains Play/Resume alongside its existing actions, including
  From the start and Remove from Continue Watching. Play key, cached hub order and gates unchanged.
- Aperture (`HeroArt`, B): 1280×720 at x=640, y=0, bleeding off top/right. Static gradient layers on
  its own left edge (x 640→960, `--bg`→0) and bottom (y 480→720). Swaps after the rest.
- Slate (team decision: 2 lines) x=80, y=136, w=880, h=300, `contain:strict`: micro eyebrow (row
  name, `--text-2`) · logo max 600×104 or display title 1 line · meta line (year · runtime · rating
  chip · 4K/HDR chips · ★) · body-l summary 2 lines · hint `--fs-label` (e.g. "OK Resume · Hold OK
  More"). Kids: no summary or ratings.
- Rows lane: active row title y=468, frames y=520. Outgoing rows above are clipped under the slate
  (not faded). Row title h3, frames from x=80, clip from x=70. Continue Watching `wide` 400×225
  (gold bar in the frame; "S3 · E4 · 18m left" in the caption's sub-line); other hubs `land`
  360×202 or `poster` 220×330 per hub type. Every tile has a caption **[Cx, settled]**: title
  `--fs-label`/600 `--text` 1 line + sub `--fs-label`/500 `--text-2` 1 line; caption + gap = 74
  (10 + 64), then 68 from caption end to the next row's frames (heading 52 above them). Where
  another row exists, show its heading and the art that fits above y=1080: 193 px below the next
  frame's top after a wide row, 216 px after a landscape row, 88 px after a poster row.
- All rows/gates unchanged: Watch Together (Plex + SyncPlay), Downloading, Requests, Coming up,
  Recently added, server hubs, Discover, For you (More like this / Not for me), Worth requesting.
  Update notice via `notice()`.
- Empty Home: message + a focusable Retry, and Up from it opens the bar.

**Library** (and Watchlist, Browse — same `Grid`, `captionH` 32 Library/Browse, 64 Watchlist)
- Header y=112..176: h1 title + count (`--fs-label`, `--text-2`) at x=80; controls right-aligned to
  x=1840: **Sort · Show · View · Filter · Jump** (`btn` 56 high) **[Cx]**. Sort/Filter keep today's
  lists, saved values, grouped Year/Decade, Surprise me and backend guards; current value in the
  label ("Sort: A–Z"). Show = All/Unwatched. View = poster/landscape, stored in the existing
  `libView` record, poster by default. Yellow still cycles sort.
- Focus line y=184..220 **[Cl]**: "The Salt Road · 2024 · 2h 11m · Drama · ★ 8.1" (`--fs-label`).
- Grid x=80, y=244, clipped from x=70: 7 columns, poster 216×324, stride 252 × 392 (frame 324 + 8 +
  caption 32 + gap 28) **[Ag]**; last column ends x=1808. Two full rows + third peeking.
  Landscape view: 4 columns of 400×225.
- Letter column at x=1856 (title sort only), 22 px letters on a 28 px stride (27 letters incl. `#`
  end by y=1000), current letter gold, not focusable. CH▲/▼ keep the letter/page fallback.
  **Jump** opens a letter matrix sheet (`LetterPicker`, 6 columns of 88×72 cells) built from the
  current letter index incl. its `#` bucket; Jump is shown only when that index is valid **[Cx]**.
- Loading/empty/error/retry keep final geometry. Background: ambience only, no art **[Cl]**.
- Watchlist: keeps Refresh/Retry and Remove (Hold OK); two-line caption with status `Ready` (ok) /
  `Downloading 42%` / `Waiting` / `Requested`; ready-title and catalog actions unchanged.
- Browse (collection/playlist): pushed, crumb, same grid; keeps retry and ordered selection.

**Detail — movie / episode** (C). Crumb + clock. Aperture as Home.
- Left column x=80, w=960: micro eyebrow (type · collection, or "Show · S1 E3") y=120 · logo max
  640×140 or display title ≤2 lines (box 164..324) · meta y=340 (+ IMDb/RT/TMDB chips) · credits
  `--fs-label` y=388 (director · 3 cast) · body-l summary 3 lines y=436 · resume bar 8 px + "48m
  left" y=566 · actions y=626, 72 high: **Play/Resume · From the start · Trailer · ⋯** (at most four
  header actions [Cl]; when the resolved target is in progress, offer From the start in the header,
  or in ⋯ if the header is full — movies and resolved episodes, including on show/season pages). ⋯ keeps every existing action: Mark
  (un)watched, Mark season, Go to show, Watch together, More info, Delete (owner, not kids, via Confirm).
- **How it plays on this TV** card [Ag, settled]: x=1184, y=280, 656×520, `--surface`, `--r-card`,
  padding 32. Micro title, then 4 rows 72 high: Version · Quality · Audio · Subtitles, for every
  playable target. A row is focusable when it has a choice or a search action (Subtitles with only
  Off stays focusable for search). Name `--fs-label` `--text-2` left, value `--fs-body` right. OK
  opens the Picker with today's choices (Original, Off, Search subtitles…, Find more subtitles
  (Bazarr)… when configured); remembered version/audio/subtitles unchanged.
- Card footer [Cx]: derived from `playbackMode()` and known inputs only: "Expected: Direct play"
  (`--ok`) or "Expected: Conversion needed" (`--warn`), else "Checking…" (`--text-2`) while inputs
  are incomplete. When Force direct play is on, explain that it favors the original file despite compatibility
  checks. If a quality cap or Dolby Vision without a fallback still requires conversion, show that
  reason when confirmed by the inputs. A conversion reason is shown only when those
  inputs support it. Direct Stream and conversion details belong to the player. Never gold.
- D-pad [Cx]: Left/Right across actions; Right from the last action → first actionable card row;
  Up/Down in card; Left → the invoking action. Down from actions or the last actionable row → first
  available body zone, skipping absent ones; body scrolls `translateY`. Body rows keep `detail.js`'s
  existing set and order (Extras, Cast as 176 round with 2-line caption, collection); no new rows.
  Up from the first body item → the header opener it came from.
- Theme music, trailers, extras, collections, catalog fallbacks unchanged.

**Detail — show / season** (C). Same header; summary 2 lines; actions **Play S2 E5 · Shuffle ·
Trailer · ⋯**; card shows the same four rows for the resolved episode.
- Episodes section [Ag, settled]: peeks at y=820. Down → body `translateY(-700px)` so it fills
  y=120..1040: micro labels at y=120 ("Seasons", "Season 2 · 10 episodes"), lists from y=164.
  Season list x=80, w=400, rows 72 + 8 (stride 80), clipped to y=164..1040 and scrolled
  (`translateY`) for long lists (20+ seasons) **[Ag]**: "Season 2" `--fs-body` + right "3 left"/✓
  `--fs-label`; Specials and ★ Top rated last. Current season: `--surface-2` + 4 px gold bar left;
  focused: white fill. Episode list x=528, w=1312: cards 176 high, stride 192, virtualized: still
  288×162 (+ 5 px gold progress) · "5 · The Lantern" h3 1 line · meta `--fs-label` "48m · ★ 8.9 ·
  12m left" or ✓ · summary 2 lines `--fs-label` `--text-2` (fixed height). Focus = ring around the
  card; ring moves vertically.
- D-pad [Cx]: Right from the last action enters the first actionable card row. Left from the card
  restores the invoking action. Down from actions or the last actionable card row enters the first
  available body zone (Episodes, Cast, then Extras), skipping absent zones. Up/Down in seasons moves
  focus; the list follows after 200 ms rest. Right → that season's remembered episode (first
  unwatched by default); Left → the selected season. Up from the first season/episode → header
  opener. Down past the last episode → Cast → Extras (as `detail.js` has them). OK on episode =
  existing action; Hold OK = TileMenu. A season route lands on its season; Back restores by season +
  episode key. ★ Top rated stays separate from the chronological Play target, and its synthetic
  season key is restored across refresh.

**Catalog** (base layout in C's `title.css`, B-only rules in `browse.css`; reuses `.title-head`) —
same header; actions **Add to Watchlist / Request · Trailer · More info**; card titled
"Availability": On Watchlist / Requested / Downloading 42% (gold bar) / Not available, with Plex
Discover and Jellyfin(arr) paths as today.
**Info** (C) — pushed text page, sections (Overview, Cast & crew, File), Up/Down scroll by 240.
**Person** (B) — photo 240 round at (80,120), name h1, bio body-l 3 lines; rows per library below.

**Search** (B) — bar screen. Field x=80, y=120, 1760×80, `--surface`, r16; focused = `.ring` (with
moat, not a bare box-shadow) **[Ag]**; OK opens the native IME; query stays visible. Parsed-query
chips at y=216 (display only) reflect only filters actually applied to the results **[Ag+Cx]**.
Empty: "Try" chips row (focusable) + recent searches. Results from y=280: captioned rows Top hits ·
Movies · Shows · Episodes (`episode` 384×216) · People (`person`, OK opens the existing Person route
with the backend's person id) · Not on your server (badge "Request"/"On Watchlist" → catalog).
`smartRow()` results kept. Play and Hold OK on eligible tiles. Searching / no results / retry
states. Rows keep focus by key as slower groups arrive. Right/Down from the field → first result;
Back closes the IME first [Cx].

**Player** (C). The HUD uses gradients over the video **[Cl/Ag]**.
- Top band 1920×200 gradient: title h2 or logo ≤84 high at (80,48); sub "S1 · E3 · Fault Lines";
  play-info line from `showPlayback()`: chip `Direct Play` (ok) / `Direct Stream` (ok) /
  `Transcoding` (warn) + stream/decision details ("4K · Dolby Vision · TrueHD 7.1"). Right: clock,
  "Ends 23:41", Watch Together chip. Paused: big clock top-right (as today).
- Bottom deck 1920×380 gradient to 92 % black: bar x=96, y=900, 1728×8 (12 while seeking), chapter
  ticks 3 px, gold fill, white knob; times `--fs-label` under it. Control row y=968, 64 high:
  ⏮ ⏯ ⏭ (64×64; ⏮/⏭ episodes only) · **Audio · Subtitles · Quality/Version · Chapters** pills with
  values (Audio and Chapters omitted when empty) · ⋯ (all available options) · Watch together
  (group only). Seek: 320×180 BIF/trickplay preview + white time tag; OK commits, Back abandons,
  focus stays on the bar while scrubbing **[Cx]**. Keys unchanged: Up for HUD, Down for controls,
  transport seek/episode keys, CH/green for subtitles; Plex/SyncPlay episode and skip guards kept.
- **Options menu**. A 600px-wide floating surface sits 80px from the right and bottom edges.
  The single recycled list fits its rows up to a 368px cap, with a position count when it scrolls.
  A heading identifies the current view, white fill shows focus, and a gold check shows each
  current choice. Lower captions stay to the left of the menu. Top signs retain their normal
  clearance from the clock when paused.
  - **More** or **Down from Play/Pause** opens the available categories with current values and
    chevrons. Right or OK opens choices. Back or Left returns to the focused category. Back
    from the category list restores the invoking control.
  - **Audio**, **Subtitles**, **Quality/Version** and **Chapters** open their choices directly on
    the current value. Back restores the invoking control. Left opens the category list.
    Quality and Version choices share the same list. Episodes are omitted during Watch Together.
  - **Subtitles** includes Timing for sidecar text and Search subtitles… in the same list. OK on
    Timing starts adjustment, Left/Right changes the offset, and Back returns to the Timing row.
    Back from subtitle search restores the Search subtitles… row.
- Skip intro/credits: bottom-right pill (right 80, bottom 220 with HUD / 80 without, hidden during seek preview); white fill only
  while it owns OK (existing OK-priority rules), neutral otherwise. Up next, Still watching/Sleep,
  error, postplay picks, Watch Together lobby: `--surface` cards r20, 640 wide, bottom-right (lobby
  centred). HDR: HUD + subs 85 %. App-drawn subtitles and top signs stay clear of every overlay;
  size/colour/background classes unchanged. Validate captions on both TV platforms, including
  embedded and burned-in cues whose position the app cannot set.

**Settings** (A) — bar screen; mounts Rail and populates sections. Two panes, `contain:strict`.
Categories x=80, y=136, w=440, rows 80 (stride 88): from `settings-groups.js`. Selected:
`--surface-2` + 4 px gold bar. Rows x=584, w=1256, 88 high (stride 96), 7 visible, slides
`translateY`: label left, value right `--text-2`, toggles On/Off. Help slot x=584, y=840, 1256×160,
`--surface`, r20, body-l `--text-2` 3 lines **[Cl]**. Right enters the group, Left returns.
MediaDash configuration stays reachable even when MediaDash is Off. Sub-screens Kids, Downloads,
Updates: pushed, crumb, same row component.

**Server** (A) — bar screen when MediaDash is allowed; mounts Rail. Header y=120: micro "SERVER",
status word h1 in ok/warn/danger (Healthy / 2 need attention / Offline), meta "Checked 21:40";
Refresh · Update all at the right (Update all hidden unless `actions_enabled`; read-only notice row
otherwise). One list x=80..1840 of 88 px rows grouped by micro labels (`--text-2`): Needs attention
· Media server · Downloads · Updates. Row: status dot, label + sub, chip (OK / UPDATE / DOWN), gold
progress. Kept as today: stale payload during refresh, stale/error and playback guards,
`offlineRows()` (Try again, Server settings), password prompts, Confirm/force flows for eligible owners.

**Who's watching** (A) — no bar. Mark at (936,120). h1 centred y=200. Avatars 200 round, stride 248,
centred row y=380; scrolls past 6. Name `--fs-body` at y=608; second line: "Watching now" (gold),
lock + "PIN", or "Kids" chip. Focus = ring. Footer y=960: account · server `--text-2`. PIN: Prompt
with 4 digit boxes 96×112. Jellyfin password / Quick Connect unchanged.

**Login / Jellyfin login** (A) — no bar. Left x=160: h1, steps in body-l. Right: `--surface` card
640×520 with the link code in display size (+0.2em) and the QR in a 320×320 white box. Server choice
uses settings rows. Jellyfin: address Prompt, then Quick Connect code card.

**Kids mode** (`html.kids`, A + each area) [Cx] — bar keeps Home, the Libraries picker, Search,
Settings and the profile pill with "Kids". Existing library eligibility and rating rules apply,
including the marked-library exception for unrated titles. Slate drops summary + ratings. No
Discover/Request rows, Delete, Server, requests (logic unchanged). Settings shows the existing
Account rows Kids mode, Profile/User and Sign out, with the current PIN prompts. Rating gates at
browse, route and playback unchanged.

**Confirm / Prompt** (A) — centred `--surface` card 880 wide r20, h2 title, body, buttons
right-aligned; Cancel focused first; progress/status line under. Prompt: one field 80 high.

## 4. Shared components and owners
| Component | Class / API | Owner |
|---|---|---|
| Tokens, reset, fonts, splash, `app.css` imports | `tokens.css`, `base.css`, `app.css` | A |
| Buttons `btn`, `btn.primary`, `btn.icon` (72×72), `btn.danger`; `chip`, `badge`, `opt`, `pill`, `toggle`, key hint, status dot, progress `.bar>i`, spinner, crumb, `.ring` look | `components.css` | A |
| Top bar, its Libraries Picker, clock, crumb | `ui/rail.js` (below), `mountClock`, `mountCrumb(parent)→{set(text)}`; keep `railItemKey`, `railFocusIndex`, `MARK_SVG` exports | A |
| Picker sheet (720 wide, rows 72, 11 visible), letter matrix | `ui/picker.js` `Picker` (API unchanged) + `LetterPicker` `{isOpen,open,close,onKey}` | A |
| Notice/toast, motion, icons, seasonal theme, perf HUD, `util/*` | `ui/notice.js`, `motion.js`, `icons.js`, `season.js`, `hud.js`, `util/*` | A |
| Screenshot tooling, fixtures, baselines, CI | `tools/screenshots.mjs`, `tools/mock-*.mjs`, `tools/screens-baseline/`, CI config | A |
| Tile + caption, Row, Grid (`captionH`), TileMenu, images | `ui/tile.js`, `row.js`, `grid.js`, `tilemenu.js`, `images.js` | B |
| Aperture art + ambience, slate | `ui/backdrop.js` `HeroArt`, `.slate` in `browse.css` | B |
| Title header, how-it-plays card, season/episode lists, catalog base layout | `.title-head`, `.play-card`, `ui/episodes.js` (new) in `title.css` | C |
| Options menu, HUD cards | `.options-menu`, `.card` in `player.css` | C |
| Logo, theme music, subtitle search | `ui/logo.js`, `theme-music.js`, `subsearch.js` | C |
B and C request edits to A-owned files in `team/requests.md`. Shared selectors are scoped to their
component and owner: Picker rows (A) vs player value rows (C); ring *look* (A, `components.css`) vs
ring *placement* (each area's screen file).

## 5. Chromium 68 / performance checklist (enforced by `tools/test-chrome68.mjs`)
- [ ] CSS: no `gap`/`row-gap`/`column-gap` (margins; grids use `grid-gap`), no `inset`,
  `aspect-ratio`, `clamp()/min()/max()`, `:is()/:where()/:focus-visible`, `backdrop-filter`,
  `filter: blur`, `mask-image` (incl. `-webkit-`), `outline:` (except `none`/`0`).
- [ ] JS (excluding `vendor/`): no `?.`, `??`, class fields, `.flat(`, `.flatMap(`, `Object.fromEntries`,
  `.matchAll(`, `Promise.allSettled`, `globalThis`, `.replaceAll(`.
- [ ] Animate transform/opacity only, on elements with a permanent layer; no animated
  box-shadow/width/height/top/left. Tiles get no `will-change`; row/grid tracks, rings, sheets and
  the aperture do.
- [ ] Aperture: callers size URLs via the backend to ≤1280×720; external art uses a bounded variant
  or keeps the matte. At most 2 large images (current + latest target, pending decodes included);
  none before the 250 ms rest; none while `html.fast`. Hide and held keys cancel or defer; the rest
  interval restarts after key release. Tile images sized to CSS px via `images.js`. The Settings
  legacy-renderer demo is outside the production budget.
- [ ] Gradients: only static, bounded ones (bar 1920×160, aperture edges, HUD 200/380). Ambience
  stays the 2×2 WebGL canvas.
- [ ] `contain:strict` on slate, rows, tiles, cards and settings panes. The Options menu uses
  `contain: layout paint` so its height follows the list.
- [ ] Fixed line counts and heights; ellipsis; no auto-growing text blocks.
- [ ] Budgets on Q60B + a webOS 5 TV with `ui/hud.js`: cached Home ≤ 1 s, key-to-focus ≤ 1 frame,
  held scroll ≥ 50 fps, art swap ≤ 2 dropped frames.

## 6. Build plan
**Step 0 (Area A, one PR on `redesign/team`; strictly no visual change) [Cx+Ag].**
1. Split `app/css/app.css` into ordered, contiguous runs, one file per owner area (`tokens`, `base`,
   `components`, `shell`, `browse`, `title`, `player`, `system`); where owners interleave, use
   numbered partials (`browse-2.css`, …). `app.css` becomes only `@import` lines in original
   cascade order. Same relative asset paths (`../fonts/…`) and effective token values, including the
   `html.xmas` overrides. `index.html` unchanged.
2. Tokens: legacy names keep their values (`--bg #07080A`, `--accent`, `--raised`, `--cream`,
   `--dim`, `--faint`, `--display`, `--body`, marked `/* legacy: remove in integration */`). New
   tokens get the §1 values; a new token whose name collides with a different legacy value is
   declared under a temporary name (`--rd-bg:#000000`) until integration.
3. Add `tools/test-chrome68.mjs` with an exact, tracked exception list of the pre-existing hits:
   the 5 flex `gap` rules (`.rail-foot` → A; `.hero-meta`, `.hero-actions`, `.lib-letters` → B;
   `.detail-meta` → C) and the 3 `-webkit-mask-image` `.tracks-list` rules
   (→ C), plus any pre-existing motion violations if that check is enforced. The test fails on any
   new hit and on any listed exception that no longer exists. Each owner removes its entries when
   replacing those rules in its own files; the list must be empty at integration.
4. Release builds: `scripts/deploy.sh` bundles CSS (`--bundle --external:*.woff2` or an equivalent
   asset rule) into one minified `app.css`, then deletes the imported partials from `$OUT/css` only
   if bundling succeeded. Dev and the plain-module fallback keep the partials.
5. Proof: `node --test tools/test-*.mjs` green; `node tools/screenshots.mjs` matches the **current**
   Ubuntu baselines; both release outputs (`--build-only`, `--webos --build-only`) load fonts and
   have no unresolved CSS `@import`.

**Contract commit (A, after Step 0, before anyone branches) [Cx+Ag].**
- `Rail(parent,{current,onActivate})` → `{el,setSections,openRail,closeRail,onKey,isOpen,paintWho,
  paintServer,syncServer,destroy}`. Rail owns its internal Libraries `Picker` and `.rail-open`,
  keeps `isOpen()` true while its picker is open, returns `'closed'` from `onKey` only when content
  regains ownership, and calls `onActivate({id:'section', section})`. A mounts Rail in `settings.js`
  and `server.js` and populates both Libraries pickers from the active server via `setSections`.
  B removes Rail from `browse.js` (crumb instead).
- `nav.activateRail(n)` gets the single-destination / reselect / lazy-resolve rules (§2); callers
  don't change.
- Crumbs: `router.push`/`pushAsync` capture the initiating screen's `crumb` string as `screen.from`;
  `replace` keeps the old origin. `mountCrumb` mounts once per screen and updates on reveal.
- `LetterPicker(parent)` → `{isOpen,open,close,onKey}`; shared component selectors in `components.css`.
- B supplies compatible stubs: Row/Grid/tile (`caption`, `captionH`) and `HeroArt`, which accepts
  both the legacy class string and `{mode:'aperture'}`; `.set(url)` debounces by `--art-rest`, skips
  while fast; `.clear()` cancels timers and invalidates pending swaps. HeroArt keeps `.hero-art`
  alongside `.aperture`, and the bar keeps `.rail-mark`, so `season.js` snow/hat/lights keep working
  (lights must clear `.topbar`); otherwise A updates `season.js` at integration.
- Shared API consumers keep working throughout; screens add only prefixed classes (`.home-`,
  `.lib-`, `.search-`, `.detail-`, `.ep-`, `.osd-`, `.opts-`).

**Areas (exclusive files; anything else = a note in `team/requests.md` to the owner).**
| Area | Builder | Reviewer | CSS | JS |
|---|---|---|---|---|
| **A Shell & system** | Antigravity | Codex | `app.css`, tokens, base, components, shell, system | `index.html`, `app.js`, `main.js`, `nav.js`, `router.js`, `input.js`, `session.js`, `util/*`, `ui/rail.js picker.js notice.js motion.js icons.js season.js hud.js`, `screens/settings.js settings-groups.js server.js users.js login.js jellyfin-login.js kids.js downloads.js updates.js confirm.js prompt.js`, `scripts/deploy.sh`, `tools/*` (screenshots, fixtures, baselines, lint), CI |
| **B Browse** | Codex | Claude | browse | `ui/tile.js row.js grid.js tilemenu.js images.js backdrop.js`, `screens/home.js library.js search.js watchlist.js browse.js catalog.js person.js` |
| **C Titles & playback** | Claude | Antigravity | title, player | `screens/detail.js info.js player.js`, `ui/episodes.js` (new), `ui/logo.js theme-music.js subsearch.js`, `player/*` |

**Integration (A, after B and C merge):** exception list empty; delete legacy aliases (grep finds no
`--accent`, `--cream`, `--dim`, `--faint`, `--raised`, `--rd-`), rename `--rd-bg` → `--bg`, drop
Manrope 400 from `base.css`, update `tools/screenshots.mjs`, then A runs Ubuntu baseline generation
on the integration branch before merge and checks the images plus focus assertions.

## 7. Acceptance
- `node --test tools/test-*.mjs` passes (all existing suites, incl. `test-server-screen` rail exports,
  `test-kids`, `test-kids-lock`, `test-tilemenu`, `test-season`, `test-player`, `test-subtitles`,
  `test-webos`), plus new `test-chrome68`.
- `./scripts/deploy.sh --build-only` and `--webos --build-only` succeed (CI "Build" job).
- `tools/screenshots.mjs` SHOTS [Cx]: `1-home` (assert CW first tile focused; default Resume),
  `1b-home-open-page` (saved Open the page), `2-home-next-row`, `3-home-bar` (Up → bar),
  `4-library` (bar → Libraries → Movies), `5-library-last-column`, `6-detail` (fixture movie opened
  from the library so Resume can't bypass detail; Play focused), `7-detail-card` (Right × the
  fixture's actual action count → first actionable card row), `8-show-episodes` (Shows library →
  fixture Series → Down into episodes). `assertRingFits` on every ring shot.
- Manual on TV, both backends: every prior screen action reachable by D-pad, including
  acquisition/request status, smart-search results, kids PIN and guards, server actions, playback
  extras and subtitle clearance; Back/restore after detail, picker, bar, refresh; long titles;
  missing art; 20+ seasons.

## Team decisions (former open questions)
1. One Libraries picker tab for any number of sections.
2. Home slate keeps the 2-line summary (h=300) — Claude + Antigravity over Codex.
3. `--bg #000000` in the redesign; `#07080A` through Step 0.
4. Detail: Right enters the card, Down enters the body (rules in §3).
5. Builders A=Antigravity, B=Codex, C=Claude; reviews A←Codex, B←Claude, C←Antigravity.

## Sign-off changelog
| Item | Status | Where / reason |
|---|---|---|
| Cx 1, 2, 3, 5, 6, 7, 9, 10 | Applied | §1 Gold/Focus; §2 rules + contract commit; §2 bar + §3 Kids/Settings/Server; §3 Library, Detail, Player; §4–§6 owners/aperture/contracts; §6 Integration + §7 |
| Cx 4 Home | Applied except slate geometry | Majority kept the 2-line slate (h=300, y=136). CW fallback, `cwOpens` migration, real-action hint, Hold OK Play/Resume, empty state and 74/68 caption/row spacing applied |
| Cx 8 Step 0 | Applied, merged with Ag 1 | Gaps and mask rules stay as tracked lint exceptions (no visual change); list empty at integration |
| Cx 11, 12 (non-blocking) | Applied | §2 bar labels; §3 Search |
| Ag 1 mask-image out in Step 0 | Applied in spirit | Removing it in Step 0 changes visuals; tracked exception owned by C instead (team rule) |
| Ag 2, 3 | Applied | §2 rule 5; §6 contract commit |
| Ag 4 (non-blocking) | Applied | §3 Detail; body rows follow `detail.js` (no "More like this"); long season list scrolls |
| Ag 5 (non-blocking) | Applied | Library 216×324 + `captionH` (clip from x=70, not 72, for the 10 px ring allowance); Search field ring; Timing gate + empty pills; Server gating/offline rows |
| Mock | Updated | neutral badges ≥22 px, neutral Skip, Search field ring, library 216×324 grid, 28 px letters, "Expected: Conversion needed", "Direct Play" chip |

Final confirm: Antigravity APPROVE FINAL; Codex's six final replacements (signoff-codex-final.md) applied verbatim — all three signed off.
