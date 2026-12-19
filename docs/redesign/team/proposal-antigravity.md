# Orama Redesign Proposal — Antigravity ("Aperture")

## 1. Design Idea
**Aperture** turns Orama from a floating-scrim overlay into a framed, editorial 10-foot cinema stage built on a quiet obsidian canvas (`#07080A`). An 88 px Top Horizon Bar replaces the collapsed 112 px left icon rail so every library and utility is visible at a glance, reclaiming horizontal width for full-bleed rows and side-by-side detail layouts. Above the fold, copy sits on solid obsidian beside a softly matted 16:9 key-art aperture and a 2×2 WebGL ambient tint, keeping text razor-sharp without large-area gradients or blur. Focus never scales poster tiles—avoiding layer-rescale shimmer on TV GPUs—and instead pairs a crisp `#F5C451` gold double-matted perimeter with high-contrast alabaster-filled action controls, reserving gold for brand, focus, playback progress, and live status.

## 2. Keep vs. Drop (Current App & Earlier Mockups)
- **Keep from current `app/`**: Fixed `1920×1080` layout; 2×2 WebGL `backdrop.js` ambience; virtualized `Row` and `Grid` pools with `transform`-only sliding; `images.js` 6-slot `decode()` queue; `html.fast` key-repeat throttling, `html.no-motion`, `html.playing`, and `html.xmas`; native `<input>` IME hook on Search; `Picker` slide-over; `TileMenu` Hold-OK actions; every Plex/Jellyfin/MediaDash/Watchlist/SyncPlay/Kids feature.
- **Drop from current `app/`**: Collapsed `112px` left icon rail (wastes width and hides labels until opened); `scale(1.07)` on `.tile.hot` / `.ring` (forces `will-change` on every row tile to dodge rescale blur); single-column stacked `detail.js` (pushes episodes and cast far off-screen and hides stream mode until playback); `.btn` pill fills that look identical across secondary and primary contexts.
- **Keep from the 9 mockups**: Solid-backed copy next to framed art (`claude.html` Passe-partout & `antigravity.html` Proscenium); zero-scale "black moat" focus frame (`oled/claude.html`); "How it plays on this TV" pre-play telemetry card (`round3/claude.html`); 2-column Show/Episodes split (`round3/claude.html` & `codex.html`); telemetry strips kept off poster art (`antigravity.html` Proscenium & `oled/antigravity.html` Nocturne).
- **Drop from the 9 mockups**: Heavy full-screen multi-stop scrims (`round3/claude.html`); custom on-screen grid keyboard in Search (fights Samsung/LG native IME); serif display fonts (`codex.html` House Lights—Manrope is crisper at 10-foot on 1080p/4K TVs); pure `#000` everywhere that loses card hierarchy on LED/QLED TVs like Q60B (keep `#07080A` base with `#14161B` raised cards).

## 3. Design Tokens
- **Colors**:
  - `--bg: #07080A` (stage obsidian), `--surface: #111318` (cards/drawers), `--raised: #1B1E26` (controls/placeholders), `--scrim: rgba(7, 8, 10, 0.94)` (pickers/OSD).
  - `--line: rgba(255, 255, 255, 0.10)`, `--line-strong: rgba(255, 255, 255, 0.22)`.
  - `--ink-hi: #F2F2F4`, `--ink-mid: rgba(242, 242, 244, 0.72)`, `--ink-dim: rgba(242, 242, 244, 0.48)`.
  - `--accent: #F5C451` (gold brand, tile focus ring, progress bar, active underline), `--accent-ink: #12100A`, `--accent-dark: #8A6410` (active marker on white focus).
  - `--ok: #38D399`, `--warn: #F5C451`, `--danger: #FF5C72`; `html.xmas` swaps `--accent: #E5484D`, `--pine: #2F9E6B`.
- **Type Scale (`Manrope`, `SamsungOneUI`, `sans-serif`)**:
  - Display / Detail Title: `76px`–`96px` (`800`, `line-height: 0.96`, `letter-spacing: -0.04em`).
  - Screen / Section Header: `52px` (`800`, `-0.03em`) / `28px` (`700`, `-0.01em`).
  - Eyebrow / Micro-label: `20px` (`700`, `uppercase`, `letter-spacing: 0.16em`).
  - Body / Summary: `26px` (`400`, `line-height: 1.45`, clamped 2–3 lines).
  - Controls / Buttons / Settings Row: `24px`–`26px` (`600`–`700`).
  - Tile Caption / Metadata / Badges: `22px` (`600`) primary, `19px` (`500`) secondary, `18px` (`700`) chips. (`tabular-nums` on all clocks, times, counts.)
- **Spacing & Radii**: `80px` horizontal stage margin (`x: 80..1840px`, `1760px` content width); `24px` row gap; `16px` control gap; radii `14px` (posters/art frames/drawers), `10px` (episode/wide thumbs), `28px`–`34px` (pill buttons/chips), `999px` (avatars/status dots).
- **Focus Treatment (Zero-Scale)**:
  - **Tiles**: Stationary `#F5C451` `3px` ring with `3px` `#07080A` inner gap (`box-shadow: inset 0 0 0 3px #07080A`), moving via `translate3d` on `.ring`—zero tile zoom. Inactive rows sit at `opacity: 0.52`.
  - **Buttons / Pills / Settings Rows**: Idle `rgba(255,255,255,0.10)`; active/current state gets `3px` bottom/left `#F5C451` bar; focused control turns solid `#F2F2F4` with `#07080A` text (current marker shifts to `#8A6410` so both focus and selection read clearly).
- **Motion Timings** (`--ease: cubic-bezier(0.2, 0.8, 0.2, 1)`):
  - Ring move `120ms`; button color `140ms`; row/grid track slide `240ms cubic-bezier(0.25, 0.1, 0.25, 1)` (even velocity avoids Tizen strobing); hero text swap `240ms`; picker slide-in `200ms`; `html.fast` caps track slides at `100ms` and disables crossfades; `html.no-motion` disables all transitions/animations.

## 4. App Shell & Navigation Model
- **Top Horizon Bar (`height: 88px`, `padding: 0 80px`)**: Shared by Home, Library, Watchlist, Search, and Server. Left: `#F5C451` double-chevron mark (with Santa hat in `html.xmas`). Center: horizontal tabs (`Home`, library sections, `Watchlist`, `Server` with health dot when MediaDash is allowed). Right: icon triggers (`Search`, `Settings`), active profile avatar pill (plus `Kids` gold badge or `Scanning…` status pill), and `HH:MM` clock.
- **D-Pad Flow**: `Up` from any top content row focuses the Horizon Bar (landing on the current section); `Left`/`Right` moves across tabs and right utilities; `Down` returns to content; `Back` pops sub-screens or returns to Home from a secondary tab. Pushed screens (`Detail`, `Info`, `Person`, `Settings` sub-screens, `Confirm`, `Prompt`, `Users`) replace the Horizon Bar with a compact top-left `← Back · <Origin>` crumb + top-right clock.

## 5. Screen Layouts
- **Home**: Above the fold (`y: 88..620px`) splits into Left Copy (`x: 80..800px`: eyebrow, ClearLogo or `76px` title, meta + ratings, 2-line summary, `▶ Resume`/`Play`, `From start`, `More`) and Right Framed 16:9 Art (`x: 840..1840px`, `y: 108..604px`, soft left/bottom blend into `#07080A`). Below (`y: 636..1080px`), full-width virtualized rows (`Continue Watching`, `Watch Together`, `Downloading`, `Requests`, `Coming up`, `Recently Added`, `For you`, `Discover`, `Worth requesting`). Hold `OK` opens `TileMenu`.
- **Library & Watchlist**: Horizon Bar + Control Strip (`y: 96..164px`: title + count on left; `Sort`, `Unwatched`, `Filter`, `Collections & Playlists`, `Surprise me` pills on right). Below (`y: 176..1056px`), 7-column virtualized poster grid (`220×330px`, `gapX: 36px`), focused title/year revealed in the slot below the poster, and right-edge A–Z jump rail (`x: 1868px`) bound to `CH▲`/`CH▼`. Watchlist shares this grid with status tags (`Ready`, `Downloading`, `Waiting`).
- **Detail (Movie, Episode, Catalog)**: Top 2-column stage (`y: 88..650px`). Left (`x: 80..1080px`): ClearLogo/title, tagline, meta + IMDb/RT/TMDB chips, credits, 3-line summary, resume bar, actions (`Play/Resume`, `From start`, `Trailer`, `Watch Together`, `Watchlist`, `More Info`, `Delete`, or `Request` + download bar for Catalog/Arr). Right (`x: 1140..1840px`): **"How it plays on this TV"** card with stacked selectable rows (`Version`, `Audio`, `Subtitles`, `Quality`) and a live playback-mode banner (`Direct Play` / `Direct Stream` / `Transcode` + reason). Below fold (`y: 676px+`, `detail-body` vertical slide): Cast (`160px` circles), Collection row, and Extras.
- **Detail (TV Show + Seasons + Episodes)**: Left column (`x: 80..680px`): Show title/logo, meta, `Play/Resume`, `Shuffle`, `Watch Together`, `More`, quick `Audio · Subtitles · Quality` pill strip, and a **Vertical Season List** (`Season 1..N`, `★ Top rated`, `Specials`) with unwatched counts. Right column (`x: 740..1840px`): virtualized **Episode Cards** (`280×158px` still + episode number, title, runtime/rating/watched check, progress bar, 2-line summary on focus). Scrolling down past episodes reveals Cast, Collection, and Extras.
- **Search**: Native TV IME `<input>` bar (`y: 108px`, `left: 80px`, `right: 80px`, `height: 84px`). Empty state shows smart-query hint chips (`80s horror`, `unwatched comedies under 2h`). Typing debounces (`350ms`) to show parsed Smart Filter chips + virtualized rows (`Smart match`, `Movies`, `Shows`, `Episodes`, `Not on your server` via Plex Discover or Radarr/Sonarr).
- **Player HUD + Options**: Transparent `#app` over hardware video plane. Top bar (`y: 0..190px`): title/logo, episode sub, `Direct Play`/`Direct Stream`/`Transcode` telemetry badge, `Watch Together` chip, clock + `Ends at HH:MM`. Bottom dock (`y: 740..1080px`): `1760px` chapter-ticked scrub bar with `320×180px` BIF/sprite seek thumb, time/chapter readout, and Pill Row (`Prev Ep`, `Play/Pause`, `Next Ep`, `Audio`, `Subtitles`, `Quality`, `Chapters`, `Sleep`, `Watch Together`) plus bottom-right `#F5C451` `Skip Intro/Credits` pill. Options open the right-docked `Tracks` multi-column drawer (including subtitle offset ±250 ms and search/Bazarr) or `Picker`; `.player.hdr` dims OSD/subs; `Up Next` & `Still Watching?` cards dock bottom-right.
- **Settings & Server (MediaDash)**: Two-pane layout (`x: 80..520px` categories with `#F5C451` left bar; `x: 580..1840px` `84px` setting rows). Preserves all 7 groups (`Account`, `Playback`, `Subtitles`, `Home & recs`, `Appearance`, `Downloads & updates`, `Advanced`) and sub-screens (`Kids`, `Downloads`, `Updates`, `Confirm`, `Prompt`). **Server** shows MediaDash host health summary + `Update all`/`Refresh` bar above grouped service & download rows with inline progress bars and safe actions.
- **Profile Picker (`UsersScreen`)**: Centered layout with Orama mark, *"Who's watching?"* heading, horizontal strip of `200×200px` circular portraits (`18px` gap, lock icon, `#F5C451` `Watching now` tag, `3px` gold ring on focus), plus Jellyfin Quick Connect code view.
- **Kids Mode**: `KidsScreen` manages 4-digit PIN (`PromptScreen`), max rating cycle, and per-library inclusion toggles. Active Kids mode displays a `#F5C451` `Kids` badge in the Horizon Bar, hides `Server`, blocks above-rating playback/search/requests/deletes, and requires PIN for profile switch or sign-out.

## 6. Component List
- **Tiles**: `poster` (`220×330`), `wide` (`400×225`, bottom `4px` progress + episode/time note), `grid` (`220×330`, focus-only caption), `episode` (`280×158` list card in Show detail + `384×216` row tile in Search), `land` (`360×202` extras), `person` (`160×160` circle).
- **Rows & Grids**: `Row` (pooled horizontal virtual track + stationary `.ring`), `Grid` (pooled vertical virtual rows + stationary `.ring`), `EpisodeList` (pooled vertical episode list for Show detail).
- **Navigation & Controls**: `TopNav` (88 px Horizon Bar, replacing collapsed `Rail`), `Btn` (pill `64px` high, `icon` `64×64`), `OptRow` (stackable telemetry/option row with chevron), `Chip` / `Pill` (filter & season tabs), `SettingRow` (`84px` two-column row with status dot/chip/bar).
- **Overlays & Feedback**: `Picker` (right slide-over `680px`, 11 visible rows, `two-line` support), `TracksDrawer` (2–6 col player options), `Toast / Notice` (top-center pill, `transform`+`opacity`), `UpNext / Guard` card, `Hud` (dev FPS/latency).

## 7. Performance Notes for Chromium 68 on Weak TVs
- **Zero blur/backdrop-filter/shadow animations**: Solid `#07080A`/`#111318` surfaces and `rgba(7,8,10,0.94)` overlays replace blur. Focus borders are static properties toggled by class or moved on `.ring`.
- **Zero tile rescale**: Dropping `scale(1.07)` on tiles removes per-tile `will-change` layer pressure (cutting compositor VRAM and eliminating rescale blur during fast D-pad holds).
- **Compositor-only scrolling**: `Row`, `Grid`, `EpisodeList`, `Picker`, and `Settings` move pooled DOM nodes with `translate3d` / `translateY` only, keeping fixed heights so recycling never triggers layout.
- **Image discipline**: `backdrop.js` keeps its 2×2 WebGL canvas; `HeroArt` caps at one active 16:9 aperture image + crossfade buffer; `images.js` limits concurrent decodes to 6 and cancels off-screen requests.
- **Key-repeat guard**: Retain `html.fast` (`100ms` track transitions, defer hero text/art swaps by `160ms`/`350ms` while keys are held).

## 8. Proposed 3-Way Build Split (Minimal Merge Conflicts)
Split `app/css/app.css` into 4 `<link>` stylesheets in `app/index.html` and assign strict file ownership across 3 worktrees on `redesign/team`:
- **Area A — Shell, Home, Library & Search** (`app/css/shell.css`):
  - `app/js/ui/rail.js` (refactored to Horizon Bar while preserving `Rail` export/API or updating screens cleanly), `row.js`, `grid.js`, `tile.js`, `tilemenu.js`, `backdrop.js`, `season.js`
  - `app/js/screens/home.js`, `library.js`, `watchlist.js`, `browse.js`, `search.js`, `person.js`
- **Area B — Title Detail & Playback** (`app/css/detail-player.css`):
  - `app/js/screens/detail.js`, `catalog.js`, `info.js`, `player.js`
  - `app/js/ui/subsearch.js`, `logo.js`, `theme-music.js` (plus an `EpisodeList` helper in `app/js/ui/episodes.js` if extracted from `detail.js`)
- **Area C — Tokens, System, Profiles & Server** (`app/css/tokens.css`, `app/css/system.css`):
  - `app/js/ui/picker.js`, `notice.js`, `motion.js`, `icons.js`, `hud.js`, `images.js`
  - `app/js/screens/settings.js`, `settings-groups.js`, `kids.js`, `users.js`, `login.js`, `jellyfin-login.js`, `server.js`, `downloads.js`, `updates.js`, `confirm.js`, `prompt.js`
- **Integration**: `app/index.html`, `app/js/nav.js`, and `app/js/router.js` are frozen in `SPEC.md` and updated in a single tiny integration step by Area C once A/B/C merge.
