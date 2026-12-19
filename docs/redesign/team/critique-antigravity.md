# Orama Redesign Critique — Antigravity

## 1. Critique of the Other Proposals

### Claude — "Open Stage" (`proposal-claude.md`, `mock-claude.html`)
- **Strongest ideas to keep**:
  - **Chromium 68 rigor**: Flags real engine traps (`flex gap`, `inset`, `?.`/`??`), applies `contain: strict` on fixed-size blocks, caps hero art at `1280×720` with a 250 ms focus-rest debounce, and benchmarks a stretched `480×270` scrim PNG against CSS gradients.
  - **Focus vs. gold separation**: Pure `#FFFFFF` 4 px ring (with `rgba(0,0,0,.55)` moat) and white-filled controls keep `--gold` (`#F5C451`) strictly for brand, progress, current state, and `Skip`.
  - **OLED-safe tokens & ≥20 px floor**: `#000`/`#16181B`/`#22252A` avoids 1–5% grey banding, `#F3F1EC` avoids harsh white, and `500–800` weights stay crisp at 10 feet.
  - **Tabbed 760 px Player Options sheet**: Replaces `.tracks-5/6` multi-column crowding with one wide list + top tabs (`Audio`, `Subtitles`, `Quality`, `Chapters`, `Episodes`, `Sleep`), keeping `Timing` and `Search subtitles…` in place.
  - **Fixed Settings help box & Step 0 CSS split**: Prevents row height reflow and gives the 3-way build a conflict-free base.
- **Real problems**:
  - **104 px left spine (`x=0..160` lost)**: Eight stacked unlabeled icons look similar (Movies vs. TV vs. Kids) and force a `Left` + drawer slide just to read labels, while squeezing the Library grid to `216px` posters.
  - **Dual-focus Home & clipped Row 2**: Keeping `Resume / From the start / …` buttons at `y=472` above `Continue Watching` (`y=652`) creates two vertical focus zones on Home and pushes `Recently added` (`y=972`) half off the bottom of `1080p`.
  - **Tile `scale(1.05)` + static `.ring` mismatch**: Requires asymmetric per-row ring offsets (`-8px` left, `-13px` top on wide tiles) and permanently promotes every tile frame to a GPU layer.
  - **Captionless tiles & thin Detail pre-play**: Unfocused Library posters and Home Row 2 titles omit captions below the frame, making non-English or stylized posters unreadable from a sofa. Movie Detail hides `Version/Audio/Subtitles` in small `56px` `.opt` chips with no Direct Play vs. Transcode readiness readout, and Show Detail uses a single horizontal episode strip with no visible descriptions.
  - **Muted contrast & missing Server mock**: `--text-3` (`0.50` alpha) on `#22252A` is faint on cheap VA panels; `mock-claude.html` omits a Server (MediaDash) view.

### Codex — "Program Guide" (`proposal-codex.md`, `mock-codex.html`)
- **Strongest ideas to keep**:
  - **Single-focus Home**: Starting directly on `Continue Watching` without floating hero buttons eliminates the Home/Detail split-brain and avoids clipping Row 2.
  - **Always-visible tile captions & Search layout**: Every browse tile carries title + metadata below the art, and keeping the Search query panel visible beside results lets users refine queries without losing context.
  - **D-pad invariants & two-pane Player drawer**: Rigorous focus-restoration by item/episode key, empty/error states, `-30s`/`+30s` transport pills, and a clean category+list options drawer.
- **Real problems**:
  - **10-foot density & cramped split**: A permanent `592px` preview pane plus `156px` top header and `128px` bottom bar (`y=952`) cuts Home to 3 wide tiles/row, shrinks Library to 5 columns (~1.6 rows visible), and forces poster libraries into landscape slots on Home.
  - **Confusing Bottom Bar D-pad**: `Left` from column 0 jumping down to the bottom bar breaks horizontal carousel expectations, and hiding Libraries inside a modal picker adds an extra click on every switch.
  - **Visual & Chromium 68 issues**: `#18151E`/`#302A3B` purple-tinted charcoal + `#D5C4FF` lilac focus clashes with `#F5C451` gold, Movie Detail loses full-bleed cinema art (`680×382` box on flat purple-grey), `outline` focus draws square corners on rounded tiles in Chromium 68, and `mock-codex.html` itself uses `inset: 0` (Chrome 87) on `.screen.player`/`.sheet-shade` and omits Skip Intro, BIF preview, and dedicated Server/Profiles screens.

## 2. Honest Weaknesses of Antigravity ("Aperture")
- **Broke my own Chromium 68 rule in `mock-antigravity.html`**: Used `inset: 0` (Chrome 87) and flexbox `gap` (Chrome 84) throughout the mockup—those collapse on Tizen 6.5 (Chromium 68). Claude's margin discipline is required.
- **Overused gold `#F5C451`**: Using gold for brand, active underline, tile focus ring, progress bars, `Direct Play` badge, `4K DV` chip, and Search chips destroys focus hierarchy. Claude's white focus + gold semantic split is much clearer.
- **Type & contrast below 10-foot floor**: `18–19px` badges/subtitles/letter-rail, `400`-weight summaries, and `0.48` dim ink are harder to read at 3 m than Claude's `≥20–22px`, `500+` weight floor.
- **Boxed Home art & dual-focus hero**: The `1000×496` `home-aperture` window loses full-bleed cinema presence, while hero buttons above `Continue Watching` still clip Row 2 (`Recently Added` half cut off).
- **Incomplete Player drawer & missing screens**: The 3-column `tracks-drawer` doesn't scale to 6 option groups (Quality/Chapters/Episodes/Sleep) like Claude's tabbed sheet; Library hides unfocused tile captions (`opacity: 0`) without a top summary line; Horizon Bar has no overflow plan for >4 libraries; `mock-antigravity.html` omitted Profile Picker, Kids mode, and a full Server screen.

## 3. Ranked Vote
1. **Claude — "Open Stage" (8 / 10)**: Most TV-realistic engineering (Chromium 68 hygiene, `contain: strict`, `1280×720` debounced art, OLED-safe palette, white focus vs. gold semantics, unified 760 px options sheet, and concrete Step 0 CSS plan), held back mainly by the hidden left spine and uncaptioned tiles.
2. **Antigravity — "Aperture" (7 / 10)**: Strongest screen layouts where current Orama hurts most (labeled top bar, Movie pre-play telemetry card, 2-column Show/Episodes, zero-scale tiles), undermined by `flex gap`/`inset` slips in the mock, gold overuse, and small secondary type.
3. **Codex — "Program Guide" (6 / 10)**: Solid D-pad invariants and single-zone Home focus, but the permanent 34%-width preview + bottom bar cramp rows/grids, `Left`-to-bottom-bar navigation feels unnatural, and the lilac/purple palette + small detail still lose Orama's cinema feel.

## 4. Concrete Merged Direction
- **Navigation shell**: Antigravity's **88 px Top Horizon Bar** (always-visible tabs, right utility cluster with Claude's 2-min idle fade) + Codex's **Libraries picker fallback** when a server exposes >4 libraries so tabs never collide with utilities.
- **Focus treatment**: Claude's **pure `#FFFFFF` 4 px ring with 4 px black moat** and solid `#FFFFFF` control fills + Antigravity's **zero-scale tiles** (drop `scale(1.05)`, keeping `.ring` exact-fit with no per-tile GPU layer). Reserve `#F5C451` gold for brand, progress, current indicator, and `Skip`.
- **Home layout**: Claude's **full-bleed 1280×720 debounced art + 2-stop scrim** + Codex's **no-hero-buttons single-zone focus** (start directly on `Continue Watching`; move `From start / More` to Detail & Hold-OK). This keeps the top slate compact enough to show **2 full unclipped rows** (wide `400×225` Continue Watching + `220×330` posters with 1-line captions below).
- **Detail layout**: Claude's full-bleed backdrop + Antigravity's **2-column Movie stage** (copy/actions left, **"How it plays on this TV"** selectable card + live Direct Play/Transcode banner right) and **2-column Show stage** (metadata + vertical Season rail + `Top rated` left, virtualized Episode cards with stills/summaries right), preserving Claude's `More` actions and Codex's key-based focus restore.
- **Player options**: Claude's **760 px single-list tabbed right sheet** (`Audio · Subtitles · Version/Quality · Chapters · Episodes · Sleep`, keeping Timing & Bazarr search inside Subtitles), paired with Antigravity's top-bar live mode badge + Watch Together chip + `Ends at HH:MM`, and Codex's `-30s`/`+30s` transport pills alongside `Prev/Play/Next` and BIF seek thumb.
- **Color & tokens**: Claude's **OLED-safe neutral palette** (`#000`, `#16181B`, `#22252A`, `#F3F1EC`, `--ok`/`--warn`/`--danger`, `html.xmas`), **`≥20–22 px` type floor** (`weight 500+`, `tabular-nums`), and strict **Chromium 68 CSS rules** (margins over `flex gap`, physical `top/left/right/bottom` over `inset`, `contain: strict`, no `?.`/`??`).
- **Build split**: Claude's **Step 0** (split `app.css` into modular stylesheets with variable aliases on `redesign/team` + Chromium 68 lint check before branching), then 3 exclusive areas: **A** Shell, Home, Search, shared tokens/tiles/row; **B** Library, Watchlist, Detail, Catalog, Person, Picker/TileMenu/Sheets; **C** Player, Settings, Server, Kids, Profiles, Login.

Ranked vote: 1. Claude (8/10), 2. Antigravity (7/10), 3. Codex (6/10).
