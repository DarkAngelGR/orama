# Orama Phase 1 · Program Guide

Open Home on the first playable item in Continue Watching, with two browsable shelves and a fixed preview beside them. The viewer can scan several titles, see which episode or film will play, and resume with OK. A labeled bottom bar makes destinations predictable across browsing screens. Detail and playback use the full screen for title information and controls. Warm charcoal surfaces, a pale lilac focus frame, and the original gold double chevron let the media artwork supply most of the color. The design is sized for a remote and a sofa at 1920 × 1080.

## Current Orama

- Keep cached Home, the current row priorities and profile/setting gates, Continue Watching metadata, quick play, hold-OK title menus, and the full set of live, recommendation, Discover, and Watch Together rows. Replace the full-screen hero cycle with a bounded preview and give the first shelf the first keypress.
- Keep fixed-size recycling in `Row` and `Grid`, image URL sizing and the image queue, search generations, the router and input repeat handling, and key-based focus restoration. Replace the expanding icon rail with labeled destinations in a fixed band. Replace focus zoom and large filled pills with a constant-size outline.
- Keep detail's separate playback choices, versions, episode context, ratings, cast, extras, theme music and collections. Give Play, track choices, and episodic browsing separate navigation stops so arriving at an episode preserves the viewer's season and playback context.
- Keep the player engine, transport shortcuts, chapter/BIF preview, subtitle renderer, group controls and guards. Replace the dense all-column options display with a labeled category list and one wide value list.
- Keep Settings groups, provider and role-specific capabilities, profile sign-in, parental rules and MediaDash safeguards. Express state in readable text beside the action that changes it. Preserve appearance preferences, including animation and seasonal options. Seasonal decoration belongs in bounded shell areas and uses the same focus treatment.

## Earlier mockups

| Source | Keep | Drop |
| --- | --- | --- |
| Round 1 Claude · Passe-partout | Text on a solid matte and a fixed-size focus frame for consistent readability. | Captionless shelves. Neighboring titles should be identifiable before focusing them. |
| Round 1 Codex · House Lights | Art-free captions and a bottom playback dock that leaves the picture open. | Top tabs and the large lead banner. Home starts with choices from the viewer's own history. |
| Round 1 Antigravity · Proscenium | Progress in the tile footer and technical details outside the image. | Stream telemetry on Home. Time remaining and episode context answer the browsing question. |
| OLED Claude · Pixels Off | Small bright areas and dimmer, localized playback chrome for dark rooms. | Tile veils, orbiting chrome and default 2× artwork requests. Keep neighbors legible and limit decode cost. |
| OLED Codex · Night Cinema | Title fallback when clear logos are missing and a compact readiness summary when choosing what to play. | Masked full-width art and serif display copy. Fixed bounds and one type family fit the full TV target. |
| OLED Antigravity · Nocturne | Chapter ticks and actual decoding/format status while playing. | Permanently visible codec badges and compact telemetry type. Technical detail belongs in context with room to read. |
| Round 3 Claude · Lit focus | Plain-language playback status and separate server-owned, external and people results. | Dimming whole rows and artwork on focus. Adjacent targets keep their contrast while the focus frame moves. |
| Round 3 Codex | The library's focused-item preview, with copy below the image. | The full-height sage rail and serif hero. Use the same bottom band and sans-serif type on browse routes. |
| Round 3 Antigravity | Visible server health, download progress and settings coverage. | The persistent icon rail and badge clusters. Use labeled destinations and plain text for status. |

## Tokens at 1920 × 1080

| Token | Value |
| --- | --- |
| Canvas / shell / raised | `#18151E` / `#211D29` / `#302A3B` |
| Divider / main ink / secondary | `#493F55` / `#F5F0F6` / `#C4BACD` |
| Brand and progress | `#F5C451`, original double chevron |
| Focus / separation | `#D5C4FF` 4 px stroke, 4 px flat canvas gap, no zoom. Use an outer frame with an inset fallback at clip edges. |
| Selected / current | `#302A3B` with a 4 px light rule or a check and a text value. Selection stays visible with focus elsewhere. |
| State | Ready `#9CDBBB`, attention `#FFD19A`, error `#FF9DAB`. Pair color with a status word. |
| Action | Primary `#EADFF2` with `#22192C` ink, secondary raised surface, destructive uses error ink and confirmation. |
| Typography | Local Manrope or SamsungOneUI / system sans. 68/76 px title (800), 48/56 px page title (800), 32/40 px section (700), 28/40 px body and large label (500/700), 24/32 px button and caption (700), 22/30 px metadata and shortcut hint (500/600). |
| Spacing | 8, 12, 16, 24, 32, 48, 64 px. Outer safe inset 64 px horizontal / 48 px vertical. |
| Corners and targets | 4 px progress track, 8 px media/control, 12 px preview/drawer, circles for cast/profile thumbnails. Action and list targets ≥64 px tall. |
| Motion | Focus appears immediately. 120 ms shelf/grid translation, 140 ms preview opacity, 160 ms drawer translation/opacity, 180 ms route fade. Ease cubic-bezier(.2,.8,.2,1). Held directions and Animations Off snap. |

## Shell and D-pad

- Global bottom bar at y=952, 80 px tall inside the safe area. Mark at left, then Home, Libraries, Search, Watchlist, Settings, owner-only Server when available, and the named profile at right. Keep active destination indicated independently of remote focus. Show the current backend/server where it helps identify the account or library.
- Home, library, search, watchlist, settings and server are top-level destinations. Left from the first target of the leftmost zone transfers focus to the current destination in the bar. Up from the bar restores the last content target. Down at the last content row also enters the bar. Ignore directions at dead ends. On Settings and Server, a leftward boundary means the category or tab column first.
- OK opens destinations. Libraries opens a section picker with server library names and browse entry points. Opening a library restores its layout, sort and filters. Player, login/credentials, profile switching and focused detail subroutes use the full screen. Back walks the UI stack, including canceling transient editing and closing a picker before leaving its parent. At the Home root Back retains the exit confirmation.
- Left/Right moves within a shelf or group. Up/Down moves to the nearest visible column and remembers the last position in each row. At an edge, skip unavailable zones and keep the nearest available target. Hold OK retains contextual menus. Keep Play, green and CH shortcuts where already supported, with corresponding actions also accessible by D-pad.
- One active focus owner at a time. Persist route, zone and item key across back navigation, asynchronous refresh and pane close. A removed item falls back to the nearest surviving sibling or the zone heading action. In a picker, focus starts on the selected row or the first enabled choice and stays inside until close. Passive previews, progress and toasts never take focus.

## Screen layouts

### Home

- Header contains page title, viewer context and current live status if any. Upper-left shelf starts with Continue Watching. Three 368 × 207 landscapes per viewport with title, episode or year, time left and progress below art. Start on its first available item. If the row is empty, begin on the first available content row; keep browse/search reachable from an empty Home.
- A second shelf starts just below the first. Continue scrolling the left column for Recently Added, downloads, new arrivals, upcoming episodes, For You, Discover, requests and Watch Together/SyncPlay. Keep current data- and preference-driven priority/availability, including join actions. Use landscape cards on Home; preserve full poster art in a bounded slot when wide art is missing.
- Right preview remains stationary and non-focusable, with one 16:9 still, full title, episode / year, rating, remaining time and a two- or three-line summary. Its remote hint reflects the actual OK and hold-OK action on the focused item. Skip art changes during a held direction and clear stale copy immediately.
- OK on Continue Watching resumes, OK on a regular title opens detail, and Hold OK keeps start-over, go to show/season, watched state and remove actions where available. Play keeps its existing behavior. Keep the existing Watchlist and Downloads destinations and notification entries; show actionable live status as a focusable row or chip.

### Library

- Section name and count at top. A single control line contains view, sort, filter, Surprise me and a letter jump. Collections/Playlists and the existing poster / landscape view are first-class choices, with current filter values shown in text.
- Default poster grid uses five columns alongside the same preview column as Home. Posters 208 × 312, titles at 24 px and a brief year/status line. Bring a partial second row into view; scrolling and page jumps recycle slots. Landscape mode uses three columns. Left goes to the bar only from the leading boundary and Up reaches grid controls.
- CH jumps by available letters in title sort. Letter jump opens a keyboard-like matrix of available letters plus 0–9 with arrows and OK, so any remote can use it. A committed jump returns to the matching grid item. Keep lazy paging, per-profile saved views, collection/playlist routes, hold-OK actions and empty, error, loading and retry states with matching geometry.

### Detail

- Movie header uses a 16:9 still on the right, with full title, wordmark when available with bounded sizing, year, rating, runtime, scores and synopsis on the left. OK starts on Play/Resume. Trailer, Watchlist and More sit alongside as available. Preview playback configuration in a single row of four cells (Version, Quality, Audio, Subtitles), each with current value. Skip unavailable choices and show conversion warnings next to the option that causes them.
- Down reaches cast, extras, collections and related items when supported. More contains watched state, Watch Together/SyncPlay, More info and owner-only confirmed deletion; seek/resume and track choices still follow the selected version. External catalog titles use the same structure with request/Watchlist/availability/download state and supported actions in place of Play.
- A show keeps the same lead and adds Shuffle, season picker and an episode shelf. The picker offers seasons, specials and Top rated. A card shows number, title, runtime and watched/progress state outside the still. Focusing a card updates a reserved synopsis line without moving neighboring targets. OK follows the existing episode play action. Hold OK keeps episode and season actions. Season routes land on their own season, and episode routes offer Go to show and retain parent context. Restore focus by season/episode key on return.

### Search

- Fixed query field above two columns. Left has Edit query, Clear and a short empty-state example such as “unwatched comedies”. OK on Edit opens the existing native TV keyboard. With the keyboard closed, Right or Down moves into results. Back closes keyboard first and then follows the screen stack. The query stays visible while browsing categories.
- Right uses three captioned widescreen targets per row. Keep smart results, local film/show/person hubs and the separately labeled “Not on your server” group. External items route to catalog with Plex Watchlist or eligible Jellyfin request. Keep local results interactive as slower groups arrive. Keep focus by item key and provide separate searching, no results and retry states.

### Player HUD and options

- Native video remains full screen. Up reveals title, episode/version, actual Direct Play/Direct Stream/Transcode and source/output format in two short lines. Down focuses transport. Bottom dock holds elapsed and remaining, scrub progress and chapter ticks, then previous/Play/next and labeled Audio, Subtitles, Quality, Chapters and More actions as available. Keep 10 s directional seek, 30 s transport keys, repeat acceleration and thumbnail preview. While scrubbing retain focus on timeline; OK commits and Back abandons.
- Options uses a 1120 px right drawer, category list around 280 px and one wide detail column. Audio, Subtitles, Version, Quality, Chapters, Episodes and Sleep use the current lists and capability checks; overflow actions are reachable by arrows. Subtitles shows Off, tracks, conversion, timing and search; reuse current search/rendering. Keep play position when an applied change restarts the stream. Close to the invoking HUD control. Group-safe controls, invite/lobby and leave flow stay connected to the existing session state.
- Skip and Up next show a labeled primary action only when eligible. Keep sleep and Still watching confirmations, errors, postplay and group states. OK acts on the focused control while there is one. Back closes options/HUD in stack order. Local surfaces leave the middle of the picture and subtitle-safe bands clear; retain HDR dimming and top-position signs. Hidden HUD yields the screen to the picture and preserves transport behavior.

### Settings and Server

- Left index of existing groups (Account, Playback, Subtitles, Home & recommendations, Appearance, Downloads & updates, Advanced). Right pane holds 80 px rows with setting name, value and concise help only where it affects the choice. Right enters the selected group, Left restores it. Keep account/provider switching, default languages and quality, watch preferences, appearance, updates, downloads, diagnostics and server connection configuration.
- Server uses an owner-gated report with summary and freshness, then Needs attention, Downloads, Services and available updates. Use the same text rows plus progress and status, keeping the focused service stable across refresh. Retain stale/error and retry state, action availability checks, existing confirmations and active-playback protections. MediaDash endpoint/auth settings sit under the existing Settings entry.

### Profile picker and Kids mode

- Full-screen picker with “Who's watching?”, server context and named cards with 160 px photos/initials. Pair the active profile with “Watching now” and protected profiles with a lock and text. Start on the active profile; scroll horizontally for additional cards. Keep Plex Home PINs and Jellyfin cached switching, password or Quick Connect. In-progress switch keeps the focused profile key; Back returns from credentials and errors to the same card.
- Same browse shell with “Kids mode on” next to the profile; retain maximum rating, marked-library handling for unrated titles and TV-local PIN activation/exit. Keep ineligible actions and adults-only states out of the D-pad graph. Preserve enforcement at browse, route and playback gates and current permissions for requests, deletes and server actions. PIN confirmation gates exit and switching away as it does today; a canceled or failed attempt returns to the original target.

## Component inventory

- Fixed-size tile variants: wide resume, landscape, grid poster, episode, cast/person, profile. Shared image placeholder, two text lines, optional watch state and 6 px progress meter. Reuse tile menu for context actions. Fallback tile text stays visible while image loads.
- Recycled shelf, grid, category list and setting/state row. Reuse counts, loading slots and ready/error text. Library and Home share the read-only preview; focus and selection are drawn separately.
- Primary, secondary, labeled utility buttons, segmented selectors, toggle label/value, filter chip, seek bar, labeled progress, and eligible action row. Icon-only controls have a meaningful accessible name; visible labels cover the common TV actions.
- Modal picker and confirmation share the same focus/restore rules. A two-pane drawer uses category + list. PIN/native editors retain the existing credential path. Toasts are brief, bounded and non-interactive; errors that require a decision stay in the current flow.

## Weak-TV implementation

- Keep ES modules and the current Chromium 68 build target. Fixed pixels, flex and explicit grid tracks, physical inset properties and existing focus classes. Avoid reliance on flex gap, newer selectors, dynamic viewport units or modern masking. Animate only transform/opacity on bounded nodes. No giant gradients, blur, shadows or title-driven full-screen repaint.
- Draw skeletons at final dimensions and show initial cached rows without waiting for artwork, catalogue or recommendations. Let the server resize art to displayed CSS pixels. Reuse queue priorities, decode fallback, cancellation/stale checks and recycled rows/grid with bounded overscan. Allow one preview still plus one temporary incoming still. Delay image swaps during key repeat and keep text updates cheap.
- Reuse the current frame-coalesced input and press gates. Keep geometry constants with the components, avoid layout reads between writes, and promote only moving layers. Reuse player trickplay buffers and the transparent player root for AVPlay.
- Measure cold cached Home, held arrows on Home/library, search typing and seek with the existing overlay/TV bench on Q60B and a Chromium 68 webOS device. Compare against ~1 s Home and ~50 fps navigation. Exercise no-art, long titles, missing optional services, profile changes, kids limits and Back/focus restoration on both backends.

## Proposed three-way build

| Area | Exclusive files and responsibility |
| --- | --- |
| Browse and discovery | Home, library, search, browse, watchlist, catalog, person screens; row/grid/tile/tilemenu/images and the preview component; `app/css/browse.css`. Own section picker content and async focus across catalog refresh. |
| Titles and watching | Detail, info, player screens; `app/js/player/*`, subtitle search and theme music UI modules; `app/css/detail.css` and `app/css/player.css`. Own title actions, episodic navigation and AVPlay transparency/HDR HUD behavior. |
| Shell, household and operations | App/router/nav/input, rail replacement, settings/server, users/login/Jellyfin login, kids, downloads/updates and general prompts; shared picker/notice/motion/brand/backdrop modules; `app/css/app.css`, `app/css/account.css`, `app/index.html`. Own shell, routing, shared tokens and picker/row contracts. |

- Agree on focus API, size constants, route keys and the shared CSS contract before diverging. The shell owner moves or maps legacy blocks and wires stylesheet order once at the common base; browse and playback owners then write their own stylesheets in separate worktrees.
- Cross-area requests go through the owning branch. Preserve public interfaces where possible, especially for row/grid, router, pickers and media adapters. Cross-review one area each and verify navigation seams with keyboard and both TV backends.
