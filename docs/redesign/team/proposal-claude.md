# Orama redesign proposal: "Open Stage" (Claude)
Mockup: `team/mock-claude.html`. Keys 1–7 switch screens, M opens the menu, O opens player options; `#3` in the URL opens screen 3.

## The idea in one paragraph
Orama's selling point is a cinema that opens in a second, so the picture stays full-bleed, but it
gets out of the way of the words and stops costing the TV a full-screen decode on every key press.
**Open Stage** has three rules. (1) **The art is the room.** One full-bleed image per screen, shown
only once focus rests (250 ms). Until then the existing 2×2 WebGL ambience colour answers at once.
(2) **Words live on the slate.** One fixed block in the top left always describes whatever has
focus, in the same place on Home, Library and Search, so the eye never hunts. Tiles stay quiet:
art, progress and a badge, with captions only where art can't name the thing (episodes, cast).
(3) **One focus look everywhere.** A white 4 px ring with a dark moat around tiles, and a white
fill on controls. Gold is the brand, progress and "current/now", never focus. Navigation stays a
left **spine** (the app's model, one Left press away) but becomes a solid slide-over panel that
moves by transform instead of snapping its width. Nothing in the layout depends on knowing the
artwork's colours.

## Keep / drop

**From the current app — keep**
- Full-bleed hero + 2×2 WebGL ambience (`ui/backdrop.js`). It's cheap and it's the product's look.
- Manrope, white-fill focus on controls, gold progress bars. Users already know them.
- Virtualized rows with the focus anchored on the left, recycled tiles, persistent tile layers
  (the "rescale" lesson in `app.css`), `html.fast` / `html.no-motion`.
- ⋯ More on detail, Hold OK tile menu, season pills, Top rated, the letter rail, the two-pane
  settings, a picker sheet sliding in from the right.

**From the current app — drop or change**
- Rail width snap 112→400 px (a layout change on every open) → a fixed 104 px spine + a separate
  440 px solid panel that slides in with `translateX`.
- The 4–6 column `.tracks` panel (`tracks-5/6` width hacks, 22 px text over the whole screen) →
  one tabbed **options sheet** 760 px wide: one list at a time, the same component as the picker.
- Ring that scales with the tile → the ring is static and fixed per row, and only the tile frame
  scales (1.05, down from 1.07, so the ring needs less gutter).
- 18 px tile radii → 12. Big uppercase tracked eyebrows everywhere → only one micro-label style.
- Values crammed into settings rows ("On · shares titles and genres with your model provider") →
  a short value, plus one fixed help slot under the pane for the focused row.
- CSS `gap` in flex (`.hero-meta`, `.lib-letters`): Chromium 68 ignores it (flex gap only arrived
  in Chrome 84). Use margins.
- Text at 18–19 px (`.tile-grid .tile-sub`, `.server-chip`, `.lib-letters`) → nothing under 20 px.

**From the nine mockups**
| Mockup | Take | Leave |
|---|---|---|
| R1 Claude *Passe-partout* | "one place for words" → the slate | art in a window (it loses the cinema feel; r1 looked alike) |
| R1 Codex *House Lights* | sofa-readable captions; controls docked low so the top of the picture is clear | framed art, top bar |
| R1 Antigravity *Proscenium* | telemetry outside the art (episode state under the still) | sharp plaques, gold-filled focus (it clashes with gold progress) |
| OLED Claude *Pixels Off* | warm white text; no surfaces in the 1–5 % grey band; chrome dims when idle | hairline-only buttons (too faint at 3 m on an LCD) |
| OLED Codex *Night Cinema* | pure black under the player | masthead + footer bars (they eat 160 px of height) |
| OLED Antigravity *Nocturne* | live Direct Play / Dolby Vision / Atmos line in the player | feathered `mask-image` edges (costly on full-screen layers) |
| R3 Claude *Lit focus* | semantic colours for direct play vs converting | navy palette, dimming everything unfocused |
| R3 Codex | — | serif + lime (off brand), responsive web layout (we're a fixed 1920×1080) |
| R3 Antigravity | a top-right utility cluster (clock, who's watching, scan status) | the busy left rail with labels always on |

## Design tokens (`css/tokens.css`)

**Colour.** No surface sits between #000 and #121315: OLEDs band there, and LCDs show no difference.
```
--bg #000000          page base under the ambience; the player is black
--surface #16181B     solid panels: spine panel, sheets, cards, settings rows
--surface-2 #22252A   an unfocused control on a solid surface
--control rgba(255,255,255,.14)  an unfocused control over art
--line rgba(255,255,255,.10)
--text #F3F1EC        warm white, never #FFF for text
--text-2 rgba(243,241,236,.72)   meta, summaries
--text-3 rgba(243,241,236,.50)   hints, counts (only at ≥ 22 px)
--focus #FFFFFF       ring and focused fill
--on-focus #0B0C0E    text on a focused fill
--gold #F5C451        brand, progress, current/now, Skip
--gold-ink #1A1406    text on gold
--gold-deep #8A6410   a gold mark on a white focused fill
--ok #6FD3B0          direct play / healthy
--warn #FFA94D        converting / needs attention
--danger #FF5C72      errors, Delete
--scrim  two static gradients: left 0→62 %, bottom 0→60 % (see performance)
```
Christmas (`html.xmas`) keeps overriding only `--gold`, as today.

**Type** (Manrope 500/600/700/800; drop the 400 file, body becomes 500)
| Token | px / line | Weight | Use |
|---|---|---|---|
| display | 88 / 0.95, −0.035em | 800 | slate title without a logo (detail 96) |
| h1 | 64 / 1 | 800 | screen titles: Library, Settings, Who's watching |
| h2 | 44 / 1.1 | 700 | player title, sheet titles, cards |
| h3 | 30 / 52 line box | 700 | row titles |
| body-l | 28 / 1.45 | 500 | summaries (2 lines on Home, 3 on detail) |
| body | 26 / 1.3 | 600 | buttons, meta line, settings rows |
| label | 22 / 1.25 | 600 | chips, captions, times |
| micro | 20 / 28, +0.14em, caps | 700 | eyebrows, section labels (the only caps style) |

**Spacing.** 8 · 12 · 16 · 24 · 32 · 48 · 64 · 96. Safe area: 48 px top and bottom, 64 px right.
Content starts at x = 160 (spine 104 + 56); the slate and the focused tile share x = 160.

**Radii.** Tile 12 · control 16 (rounded rectangle, not a pill: bigger, calmer target) · chip 10 ·
sheet 0 (full height) · card 20 · avatar and person 50 %.

**Focus.**
- Tile: a `.ring` element, 4 px `--focus` border at an 8 px outset, plus a static
  `box-shadow: 0 0 0 4px rgba(0,0,0,.55)` moat, so it reads on white posters. The ring fades in
  (120 ms) and never moves inside a row. The tile frame scales to 1.05 on its persistent layer.
- Control: `--focus` fill, `--on-focus` text, no scale. A toggle that is on keeps a 4 px
  `--gold-deep` underline while focused.
- Behind an open sheet or the spine panel, the opener drops to its idle look (as `.picker-open`
  does today), so there is only one focus on screen.

**Motion** (transform and opacity only; all off under `html.no-motion`)
| What | Time | Curve |
|---|---|---|
| Focus ring / control fill | 120 ms / 120 ms | `--ease` / linear |
| Tile scale | 140 ms | `--ease` |
| Row / grid track | 240 ms (100 ms under `html.fast`) | even `cubic-bezier(.25,.1,.25,1)` (no strobe) |
| Spine panel, sheets | 200 ms in / 160 ms out | `--ease` |
| Screen enter | 220 ms fade + 20 px rise | `--ease` |
| Art crossfade | 320 ms, after focus rests 250 ms | linear |
| Slate text swap | 180 ms opacity 0.3→1 | linear |

## App shell and navigation
- **Spine (collapsed, 104 px).** The gold mark at the top, then icons at 50 %: Home, each library,
  Watchlist, Server (owner, with a status dot), Search, Settings. The current item is white with a
  4 × 24 px gold tick on its left. No background of its own: the screen's left scrim carries it.
- **Spine panel (open).** Left from the first column, as today. A 440 px `--surface` panel slides in
  over the spine (transform), labels at `body` size, avatar + name + server at the foot (OK there
  opens Who's watching). Content behind stays still and drops its focus look. Right or Back closes.
- **Top-right cluster** (x ≤ 1856, y = 48): scan/download status pill · Kids badge · avatar · clock.
  Static, at 70 % opacity. After 2 minutes with no key press it fades out with the scrim
  (protects OLED).
- **Key hints.** One component (coloured square + label) at the bottom of sheets and the library.
  Yellow and green keep their current jobs.
- **Back.** Closes a sheet → closes the spine → goes back a screen. Unchanged from today.

## Screens

**Home.** The slate sits at (160, 150), 940 wide: eyebrow (row name, in gold) · logo (max 640×160)
or display title · meta line (year · runtime · rating chip · 4K/HDR chips · ★) · summary in 2 lines ·
progress bar + "48m left" when the item has been started · actions (Resume, From the start, ⋯).
The rows lane starts at y = 596: one row fully in view, the next row's title and the top 110 px of
its tiles peeking. Continue Watching uses 400×225 wide tiles with the note "S3 · E4 · 18m left" and
a flush progress bar. Other hubs use 360×202 land tiles, and posters only for poster-type hubs.
Up from the first row reaches the actions. The art changes only when focus rests.

**Library.** Header at y = 56: title (h1) + count + three controls: Sort · Filter · More
(Collections, Playlists, Surprise me). Under it, a one-line slate: "The Salt Road · 2024 · 2h 11m ·
Drama · ★ 8.1". The grid has 7 columns of 216×324 posters (stride 240 × 364), starting at x = 176 and
y = 236, with two full rows and a third peeking. Posters carry only the unwatched-count or ✓ badge
and a progress bar. The letter rail sits at the right edge (24 px letters, the current letter in
gold). The background is the ambience only (no art), so it stays fast at any grid size.

**Detail, movie.** Art at full bleed, debounced the same way. The body at (160, 110): eyebrow (type ·
collection) · logo or title · meta · credits line (director, 3 stars of the cast) · summary in 3 lines ·
resume bar · actions [Play / Resume] [From the start] [Trailer] [⋯] · **spec strip**: Version ·
Quality · Audio · Subtitles as `opt` chips (name dim, value bold). Down scrolls the body
(`translateY`, as today) to Extras → Cast (round 176 px) → "More in this collection".
⋯ More keeps every item it has today: mark watched, Go to show, Watch together, More info, Delete.

**Detail, show / season / episodes.** Same top area; the summary drops to 2 lines. Actions are
[Play S2 E5] [Shuffle] [Trailer] [⋯], and the spec strip shows Audio and Subtitles (remembered per
show). Below them sit the season tabs (h3-size text, current = gold underline, focus = white fill;
"Top rated" last) and the episode row: 384×216 stills with their caption **under** the still
("5 · The Lantern", then "48m · 12m left" or "★ 8.9 · S1 E3" in Top rated). The focused episode's
one-line summary replaces its sub-caption, as today. A season opened directly lands on its tab.

**Search.** The field at (160, 64), 1696×96, radius 16, filled with `--surface`; focused = white ring.
Before typing: "Try" chips (80s horror · unwatched comedies under 2 hours · Keanu Reeves movies) and
recent searches as rows. With results: a status line ("24 matches for 80s horror"), then rows (Top
hits, Movies, Shows, Episodes, People, Not on your server). Catalog tiles carry a "Request" or
"On Watchlist" corner badge. Posters get captions here (title + year, 1 line each) because search
results are compared side by side.

**Player HUD.** The video stays untouched in the middle 60 %.
- Top band (240 px gradient): title (h2, or the logo at max 84 px high) + "S1 · E3 · Fault Lines",
  and on the right the clock and "Ends 23:41".
- Bottom deck (380 px gradient to 92 % black): the play-info line (a **Direct play** chip in `--ok`,
  **Converting** in `--warn`, then "4K · Dolby Vision · TrueHD Atmos 7.1") · the bar (1728 wide,
  8 px, 12 px while seeking; chapter notches 3 px; gold fill; a white knob) with times under it ·
  the control row: ⏮ ⏯ ⏭ (episode only) · Audio · Subtitles · Quality · Chapters · ⋯ (Sleep,
  Watch together info). Values are shown inside the pills ("Audio  English 5.1").
- Seek: a 320×180 preview above the knob, and the target time in a white tag.
- **Options sheet** (O, or OK on a pill): 760 px `--surface` at 96 %, with tabs along the top
  (Audio · Subtitles · Version/Quality · Chapters · Episodes · Sleep). Left/Right switches tab,
  Up/Down moves in the list, and the current choice carries a gold ✓. Subtitles keeps Timing and
  Search subtitles… at the end of its list. Opening from a pill lands on that pill's tab.
- Skip intro/credits: a gold control at the bottom right that steps back to 45 % exactly as today.
  Up next, Still watching / Sleep, the Watch Together chip and lobby become `--surface` cards
  (radius 20) using the same button component. Paused: the big clock top right, as today.
- HDR: the HUD and subtitles at 85 %, as today.

**Settings.** Two panes. Categories at (160, 220), 440 wide, 84 px rows; the selected one has a
`--surface-2` fill and a gold 5 px bar. Rows at (640, 220), 1120 wide, 96 px: label left, value right
(`--text-2`). The focused row is white. The long text that is crammed into values today moves to
one fixed help slot under the pane, which shows the focused row's help. Rows never change height,
so nothing lays out. The pane slides by `translateY` past 6 rows.

**Server (owner).** The same row component. Header: micro "SERVER" · status word in h1, coloured
(Healthy / 2 need attention / Offline) · meta "Checked 21:40 · MediaDash". Sections in micro gold:
Media server, Downloads, Updates. Each row has a status dot, label + sub, and a chip (OK / UPDATE /
DOWN) on the right. Progress uses the gold bar. Actions open the existing confirm screen.

**Profile picker (Who's watching?).** h1 centred at y = 230. Avatars 200 px round, 48 px apart, centred;
the row scrolls when there are more than 6. Focus: ring + scale 1.06; the name goes `--text-2` →
`--text`. A lock icon after the name for a PIN, "Current" in gold under the active one, a Kids
marker on kids profiles. The PIN prompt is the existing prompt screen with 4 large digit boxes.
Jellyfin's Quick Connect code uses the display size in gold.

**Kids mode.** `html.kids` changes the look but no layouts:
- The spine shows only Home, the allowed libraries and Search. The Kids badge sits in the
  top-right cluster.
- Every row uses posters at 260×390 with a 1-line title caption (pictures first for small viewers,
  but still readable). The slate drops the summary and ratings and keeps title + year.
- No Discover/Request rows, Delete, Server or requests (the logic already hides them).
- Settings shows only Account › Kids mode. Leaving asks for the PIN (the existing prompt).

## Components
- **Tiles** (`ui/tile.js`, sizes unchanged unless noted): `poster` 220×330 · `wide` 400×225 (note +
  bar) · `land` 360×202 · `grid` 216×324 · `episode` 384×216 + caption under · `person` 176 round +
  2-line caption · `kids` 260×390 + caption. Parts: frame, img, placeholder title (shown until art
  loads), badge (unwatched count / ✓ / Request / Kids), bar, note.
- **Row** (title h3, static ring, recycled pool) · **Grid** (static ring per grid, moving track) ·
  **Ring**.
- **Buttons:** `btn` (icon + label, 72 h, r16), `btn.primary` (gold icon), `btn.icon` (72×72, ⋯),
  `btn.danger` (red fill when focused).
- **Choice controls:** `opt` chip (name + value, 56 h), `pill` tab (season/category), `toggle row`
  (settings), `letter rail`.
- **Sheets:** `picker` (single list, right, 760), `options` (tabs + list), `tilemenu` (Hold OK, uses
  picker), `confirm` (title, text, 2 buttons, status), `prompt` (field + keypad hint, PIN boxes).
- **Feedback:** `toast` (top centre, 2 s), `notice` (app-wide, top centre, longer),
  `status pill` (scan/download with spinner), `spinner`, `badge`, `chip` (rating, 4K, HDR,
  Direct/Converting), `status dot`, `progress bar` (5 px on tiles, 8 px on the HUD).
- **Cards:** Up next, Still watching/Sleep, Together lobby, player error.
- **Shell:** spine, spine panel, top-right cluster, clock, key hints, slate.

## Performance (Chromium 68 on a 2022 mid-range TV)
- **Large images:** at most two full-screen images in the DOM (current + incoming), crossfaded by
  opacity. They are requested at **1280×720**: the scrim hides the softness, and it's 44 % fewer
  pixels to decode than 1920×1080. Nothing loads before focus has rested for 250 ms; while a key is
  held (`html.fast`) the art waits until release.
- **Scrim:** the current two full-screen CSS gradients are painted on the CPU (backdrop.js measured
  ~2 s for a full-screen radial gradient). A pre-rendered 480×270 PNG stretched by the compositor
  (like the 2×2 ambience) is to be measured against it with the perf HUD; we keep whichever wins.
- **Layers:** ambience, art, scrim, content, at most one sheet. Rows and tiles keep their
  `will-change` permanently (no layer churn). Rings never move inside a row.
- **Containment:** fixed-size slate, rows, tiles and sheets get `contain: strict` (supported since
  Chrome 52), so a text swap in the slate never lays out the rows.
- **Forbidden:** `backdrop-filter`, `filter: blur`, animated `box-shadow`, width/height/top/left
  transitions, flex `gap` (84), `inset` (87), `aspect-ratio` (88), `clamp()/min()/max()` (79),
  `:is()/:where()` (88). In JS: `?.` and `??` (Chrome 80) are syntax errors that kill a whole
  module on Tizen 6.5's engine. Check with a lint rule.
- **Text:** fixed line counts with fixed heights (no auto-growing blocks); ellipsis on one line.
- **Fonts:** 4 weights × 2 subsets, preloaded; 400 dropped.
- Budgets to verify on the TV with `ui/hud.js`: home first paint ≤ 1 s from cache, key-to-focus
  ≤ 1 frame, scrolling ≥ 50 fps with a key held, art swap ≤ 2 dropped frames.

## Build split (3 roughly equal areas)
**Step 0 (one person, merged before anyone branches, no visual change):** cut `app.css` into the
files below along its existing section comments, add `tokens.css` with the new names, and alias the
old variables onto them (`--accent: var(--gold)`), so nothing breaks while the areas move over.
`index.html` links the files in order. A screen's cross-cutting states (`.picker-open`,
`.rail-open`) move into that screen's own file, scoped by its screen class. Shared primitives
(`.btn`, `.opt`, `.pill`, `.chip`, `.ring`, focus) live in `base.css` and are frozen after day 1.
Changes to them go through a note in `team/` that all three agree to.

| Area | CSS files owned | JS owned |
|---|---|---|
| **A. Shell & browse** | `tokens.css`, `base.css`, `shell.css` (spine, cluster, clock, toast, notice, key hints, splash), `tiles.css` (tile, row, ring), `home.css`, `search.css` | `ui/rail.js`, `ui/tile.js`, `ui/row.js`, `ui/backdrop.js`, `ui/notice.js`, `ui/motion.js`, `ui/logo.js`, `ui/images.js`, `screens/home.js`, `screens/search.js` |
| **B. Titles** | `library.css` (grid, letters, lib header), `detail.css` (detail, info, person, catalog), `sheets.css` (picker, tilemenu, confirm, prompt, subsearch) | `ui/grid.js`, `ui/picker.js`, `ui/tilemenu.js`, `ui/season.js`, `ui/subsearch.js`, `ui/theme-music.js`, `screens/library.js`, `detail.js`, `info.js`, `person.js`, `catalog.js`, `watchlist.js`, `browse.js`, `confirm.js`, `prompt.js` |
| **C. Playback & system** | `player.css` (HUD, options sheet, cards, subtitles), `settings.css` (settings, server, kids, updates, downloads), `profiles.css` (users, login, Jellyfin login) | `screens/player.js`, `ui/hud.js`, `player/*`, `screens/settings.js`, `settings-groups.js`, `server.js`, `kids.js`, `users.js`, `login.js`, `jellyfin-login.js`, `updates.js`, `downloads.js` |

Weight check: A carries the shared foundation plus Home (858 lines). B carries detail (1300) and
library (691). C carries the player (1963, mostly a restyle) and the system screens. Area A lands
tokens + tiles in the first two days so B and C build on real components. Each area adds its own
screenshots to the test checklist (`docs/tv-test-checklist.md` gets one section per area,
appended at the end to avoid conflicts).
