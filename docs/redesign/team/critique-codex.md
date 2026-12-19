# Orama redesign critique · Codex

## Claude · Open Stage

**Keep**

- The full-bleed art and large top-left slate give a title the strongest sense of arrival of the
  three proposals. Keep the stable title, synopsis and action positions, especially on detail.
- The white ring with a dark moat reads on bright artwork. White-filled controls make focus clear
  even on the selected value, with gold available for progress and the current choice.
- The transform-only menu overlay improves the existing rail without moving the content. The fixed
  Settings help slot is a better home for explanations such as what Force direct play does.
- One player options list gives long track names room. Keep the direct HUD shortcuts, BIF preview,
  finish time, and explicit handling of Skip's OK priority, HDR and group playback.

**Fix**

- The slate and hero spend nearly 600 px of Home height before the shelves start. In the mock the
  second shelf's posters are cut off above their title lettering. Captionless library posters also
  make viewers focus titles one by one when logos are missing, ornate or in another language.
- The collapsed icons hide destination names, especially when several libraries use the same icon.
  The rail preserves an established Left shortcut, but the fixed list in the mock gives no sense
  of how many libraries fit or how to find the rest. The Library's 20 px, 50%-opacity letters sit
  only 24 px from the right edge, and its mock shows A–Z with “Recently added” selected.
- The 120 ms focus fade and 1.05× tile scale make a quick move less immediate and retain per-tile
  compositor layers. A pre-rendered scrim can cut paint cost, but debounce still leaves a full-stage
  blend during the 320 ms art swap. The 1280 × 720 decode has 44% of the 1080p pixels, about 56%
  fewer. Confirm the full composition on hardware. The repository's Chromium 68 target is webOS.
- The 760 px options sheet fits the short English demo labels tightly. `Version/Quality` and longer
  translations can crowd the six-tab row. The variable-height version information and long lists
  need explicit scrolling, and the selected check needs dark ink when the selected row has focus.
- Preserve the library's saved poster/landscape view, Plex Discover and Jellyfin request flows, and
  the owner-only Server action guards explicitly. Kids' 390 px posters also need their own shelf
  geometry, since the current mock's y=652 tile start leaves 38 px for captions and bottom inset.

## Antigravity · Aperture

**Keep**

- The top bar makes destinations visible from the first shelf. Up toward the bar and Down back to
  content is easy to predict. The origin crumb gives pushed screens useful context.
- The matte beside the framed Home still gives large art and text a clear hierarchy. Keeping the
  preview within one rectangle and removing tile scale are sound choices for the weak TV target.
- The season list beside episodes is the best show layout. It keeps unwatched counts and the chosen
  season beside episode titles, runtimes and progress. Movie detail's playback card puts a track
  choice and its consequence together, and Search's parsed filters show how the query was read.

**Fix**

- The Home mock highlights Resume in white and a tile in gold at the same time. Show detail does
  the same with Resume and an episode. Only the current key target should look focused. Keep
  neighbors at full opacity. The 52% shelf dimming hides useful titles, and 18–19 px secondary text
  is too small for important metadata such as letter jumps, scan state and track format.
- Per-library tabs can crowd out profile and utility controls with many sections or long titles.
  Search and Settings are icon-only. The A–Z rail relies on CH keys, and focus-only library captions
  repeat the discoverability problem. Specify an arrow/OK path and retain saved view modes.
- The HTML uses `inset` and flex `gap` throughout the shell and lists. Port it with physical offsets
  and margins for Chromium 68. The 1000 × 496 Home aperture is wider than 16:9. Set a real 16:9 slot
  with an explicit crop policy. The existing image queue drops stale queued requests and ignores
  stale completions. Active decode cancellation would need separate implementation and measurement.
- The multi-column player drawer keeps the current density problem. Its three columns have roughly
  312 px each before row padding. Splitting the same width six ways would make long track labels
  and conversion reasons hard to read. Opening the demo drawer also leaves Pause visibly focused.
- The pre-play “Direct Play” claim is categorical. Label it as an estimate based on selected
  streams, quality and device capabilities, then show actual playback mode once playback starts.
  Specify a People result path and preserve both Plex Watchlist and eligible Jellyfin requests.

## Codex · Program Guide self-critique

- The bottom bar needs a surprising Left jump from the first tile, or a trip to the last row.
  Aperture's top bar fixes both. Its seven-column library and Claude's seven-column grid also scan
  faster than my five-column layout when the viewer already knows the title. My preview repeats
  some tile metadata and takes more width than it earns during a known-title browse.
- Claude's Home has more visual character. My regular panels and cards feel closer to Settings,
  and the second shelf sits close to the bottom bar. Bring some of Aperture's art treatment into
  the preview. Keep Claude's dedicated Settings help slot instead of putting help into value rows.
- My Home copy promises Resume on every Continue Watching tile. Today `cwOpens()` supports both
  Keep watching and Open the page. Both settings must drive OK and its hint. The mock also replaces
  preview markup on focus and reads live candidate geometry on every arrow. Build on recycled rows
  and explicit focus zones. The prototype's `inset` declarations also need physical offsets.
- My show layout puts the episode shelf below the still and track strip. Aperture keeps season and
  episodes visible together, and its playback card explains more than my four cells. Claude's
  narrower options sheet leaves more picture visible than my proposed 1120 px drawer.

## Merged direction

| Decision | Take into the spec |
| --- | --- |
| Navigation shell | Aperture's fixed top bar and detail origin crumb with Program Guide's labeled Home, Libraries, Search, Watchlist, Settings, conditional Server and named profile. Open a library picker for dynamic sections. Up at the top content boundary reaches the current destination, Down restores by key, and Back closes the topmost overlay. |
| Focus | Program Guide's immediate 4 px zero-scale outline with Claude's dark 4 px moat and white-filled controls. Keep the selected check or rule independently visible. Use an inset frame at clip edges. Show one focus cue across shell, content and overlays, including during held keys. |
| Home | Program Guide's two visible, captioned shelves and bounded passive preview, with Aperture's framed art. Reserve line heights and show the actual OK action from `cwOpens()`. Preserve the existing cached hub order and gates, live join and status actions, Play and Hold OK. Apply the same persistent captions to Library, with a denser grid and a D-pad letter picker. |
| Detail | Aperture's two-column season/episode layout with Program Guide's fixed episode synopsis space and key-based return. Right enters the remembered episode and Left returns to the selected season. On movie detail use Claude's stable title/action slate on a matte beside an Aperture track card. Show an estimated conversion warning only when the current inputs support one. Preserve start-over, trailers, extras, theme music, and the existing owner and group actions. |
| Player options | Program Guide's category rail and single wide list, with Claude's direct HUD shortcuts, finish time and Skip priority. Start in the requested category on its current choice. Give two-line versions and long tracks room and recycle visible rows. Back restores the invoking control. Keep chapter/BIF seek, subtitle timing/search, HDR and group restrictions. Size the drawer against long labels and subtitle safe areas. |
| Color and type | Claude's warm ink with Aperture's layered dark surfaces. Use solid primary and secondary text on mattes, 24–28 px labels, and 22 px minimum for actionable metadata. Reserve the original gold mark and gold progress, with white for focus and text alongside every status color. Preserve seasonal settings. |
| Build split | Claude's behavior-preserving stylesheet split first, with Program Guide's ownership. Shell/system owns navigation, tokens, pickers, profiles and Server. Browse owns Home, libraries, search, watchlist, catalog and recycled media. Title/playback owns detail, episodes, playback and subtitles. Wire stylesheet order and route/focus contracts at the common base, then use three worktrees and cross-review. |

Judge the result on both backends and on the target TVs. Check cached Home near 1 s, held scrolling
near 50 fps, key-to-focus within a frame, subtitle clearance, long titles, missing artwork and
focus restoration after data changes or Back. This review used mockup source and app code.

**Ranked vote** — 1. Codex (8.5/10) · 2. Antigravity (8/10) · 3. Claude (7.5/10). Program Guide's captioned, shelf-first Home and single-list player options win for daily use. Aperture leads on navigation and show detail. Open Stage leads on cinematic presentation and continuity with today's controls.
