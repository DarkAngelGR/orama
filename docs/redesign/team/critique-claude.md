# Critique: Claude

I read all three proposals and the source of all three mockups. No headless browser was available,
so I checked layout and CSS by reading the code, not by rendering it. I grepped each mockup for
CSS and JS that Chromium 68 can't run.

## Codex: "Program Guide"

**Worth keeping**
- **The interaction model is the most complete of the three.** One focus owner at a time, focus
  restored by route + zone + item key, a removed item falls back to its nearest sibling, pickers
  open on the selected row, passive previews never take focus. SPEC.md should adopt this section
  as written.
- **Captions under tiles** (title + episode/time left). On wide Continue Watching art (backdrops
  and episode stills with no title in them) you can't name a neighbour without focusing it. Codex
  is right and I was wrong (see below).
- **Home opens on the first Continue Watching tile**, and OK resumes. One key press to play.
- **Player options as a category list plus one wide value list.** It's easier to read and to
  navigate with a D-pad than my horizontal tabs or Antigravity's 3-column drawer.
- **Seek rules:** OK commits, Back abandons, focus stays on the timeline while scrubbing.
- **The only mockup you can actually navigate with arrow keys** (spatial navigation, focus restore,
  sheets). It is evidence for the model, not just a picture of it.

**Problems**
- **Off brand and low contrast.** The palette is lilac (`#18151E` base, `#D5C4FF` focus, `#EADFF2`
  primary). A focused primary button differs from an unfocused one only by a pale-lilac 4 px
  outline around a pale-lilac fill. From the sofa that's the weakest focus of the three.
- **It looks like a web dashboard, not a cinema.** Bordered boxes everywhere, 1 px `#493F55` lines
  (they vanish or shimmer at 3 m), no full-bleed art outside the player. Visually it's the furthest
  from what Orama sells.
- **Low density.** Home shows 6 tiles (2 shelves of 3 at 368 px), because the preview column takes
  592 px. Library drops from 7 columns to 5, about 30 % fewer posters per screen in 1000-title
  libraries.
- **The bottom bar's D-pad geometry is incoherent.** Left from the first column, and Down from the
  last row, both land in a bar at the *bottom*. Down at the end of a long Home suddenly jumps into
  navigation. The bar plus its margin also costs 144 px of height on every screen.
- **The player HUD sits in opaque boxed panels** (rgba .95): a title box and a ~300 px dock. That
  covers more picture than a gradient would. The mockup also puts −30/+30 buttons where
  previous/next episode belong, and the 1120 px drawer hides 60 % of the picture.
- **Chromium 68:** native `outline` ignores `border-radius` before Chrome 94, so focus would draw
  square corners around 8 px tiles. The mockup also uses `inset:` (Chrome 87). The proposal text
  gives few concrete pixel sizes per component, which makes it hard to build from.
- **Coverage:** the profile picker, Kids mode and Server appear only as sheets in the mockup. The
  text covers them well.

## Antigravity: "Aperture"

**Worth keeping**
- **"How it plays on this TV" card on Detail:** Version, Audio, Subtitles and Quality rows, plus a
  Direct Play / Transcode line *with the reason*. It answers "will this play well?" before you
  press Play. It's the best single feature idea in the round.
- **Show detail with a vertical season list and a vertical episode list.** Number, still, title,
  runtime/★/left, and a 2-line summary. It handles 20+ anime seasons and Specials far better than
  my horizontal season tabs, and it shows four episodes with context at once.
- **Zero-scale focus.** Dropping the tile zoom removes the reason every tile needs a permanent
  `will-change` layer. That's a real VRAM and rescale-blur win on a Q60B.
- **Smart-search chips** ("Decade: 1980s · Genre: Sci-Fi") that show how the query was parsed.
  Also the `← Back · Movies` crumb on pushed screens.

**Problems**
- **Gold focus ring.** Gold is also the progress bar, the unwatched badge (gold fill), eyebrows,
  "4K" chips, the active-tab underline, Skip, and the Direct Play chip in the player. A focused
  Continue Watching tile shows a gold ring around a gold bar next to gold badges. That breaks
  "one obvious focus", and the 3 px ring is the thinnest of the three.
- **Unfocused rows at `opacity: .52`.** It hurts reading neighbours. Round 3 tried this and Codex
  already rejected it.
- **Text at 18–19 px** is written into the type scale itself (tile-sub 19, chips 18, person role,
  track sub-lines, scan pill). That's not readable from a sofa.
- **The player keeps the multi-column tracks drawer** ("2–6 col"), the thing the app most needs to
  lose. Its Direct Play chip is gold, not a status colour.
- **The top bar has no plan for many libraries.** Home + 4 libraries + Watchlist + Server + the
  right cluster already fills 1760 px. It's also reachable only with Up from the *top* row.
- **Chromium 68:** 37 flex `gap` declarations (Chrome 84) and `inset` (Chrome 87). The mockup's
  layout would collapse on the target TV.
- **Static mockup.** Focus is hard-coded and there's no navigation. Detail puts Watch Together,
  Watchlist, More Info and Delete as top-level buttons, which is too many stops, and Delete is one
  press from danger. No profile picker or Kids screen.

## My own proposal ("Open Stage"): what the others do better
- **Captionless tiles were a mistake** (Codex). The slate names only the focused tile. Captions go
  under the tiles.
- **Tile scale 1.05 is a mistake** (Antigravity, Codex). It keeps a layer on every tile for a small
  effect. The ring alone carries focus.
- **Full-bleed art on every focus rest is the riskiest performance item in the round.** It means a
  full-screen decode, a two-layer crossfade and a CPU-painted full-screen scrim, and I left the scrim
  cost "to be measured". Antigravity's bounded aperture costs about a quarter of the pixels.
- **Episodic browsing:** horizontal season tabs plus a 1-line caption row is worse than
  Antigravity's vertical lists. My detail spec strip shows values but not the Direct Play
  prediction.
- **The options sheet's 6 horizontal tabs at 22 px in 760 px are cramped.** Codex's vertical
  category list is better.
- **The icon-only spine** needs a press before you can read a label. Both others show labels.
- **It's the most conservative proposal.** It is closest to today's app and to round 1, which the
  owner already called too similar.
- **I broke my own rules.** My mockup is static (hard-coded focus), and it has 18–19 px badge and
  avatar text despite my "nothing under 20 px" rule.

My proposal still has the most buildable foundation: neutral tokens, white focus with gold kept
for brand, a forbidden-CSS/JS list with Chrome versions, `contain: strict`, measurable budgets, and
a step-0 CSS split with aliased tokens.

## Ranked vote
1. **Claude: 7/10.** Best base for visual quality, brand, 10-foot type and weak-TV rules. Its
   errors (captions, scale, full-bleed cost, season tabs) are each fixed by taking one specific
   idea from the others, not by a new direction.
2. **Codex: 6.5/10.** Best interaction and state model, best options drawer, the only working
   prototype. But its visual direction (lilac, boxed, sparse, bottom bar) would need replacing
   wholesale.
3. **Antigravity: 5.5/10.** Two of the best ideas in the round (the how-it-plays card and
   vertical episodes). But the gold focus, 18 px text, flex `gap` and multi-column drawer each break
   a hard constraint.

## Merged direction
| Decision | Take |
|---|---|
| **Navigation shell** | Left spine (Claude). Left is today's muscle memory and works from any row, unlike Up-from-top-row (Antigravity) or Left-goes-down (Codex). The panel shows labels and slides in with `translateX`. Pushed screens get Antigravity's `← Back · Origin` crumb. Codex's focus-owner/restore rules apply everywhere. |
| **Focus** | White 4 px ring at an 8 px outset with a dark moat (Claude), **no tile scale** (Antigravity/Codex). The ring is a separate element, not `outline` (Chromium 68 radius bug). Focused controls get a white fill. Gold is never focus. No dimming of unfocused rows. |
| **Home** | Focus starts on the first Continue Watching tile, OK resumes (Codex). A fixed top-left slate describes the focused item (Claude). Art goes in a bounded right-hand aperture of ≤ 1280×720, bleeding off the top/right edges, with a gradient only on its own left edge (Antigravity's cost, Claude's look), swapped after a 250 ms rest. Tiles get captions underneath (Codex). Full-width rows keep 7 posters / 4 wide tiles per row (not Codex's split column). |
| **Detail, movie** | Copy column on the left (Claude/Antigravity). "How it plays on this TV" card on the right (Antigravity), with the status line in `--ok`/`--warn` and the reason, never gold. Four actions at most (Play/Resume, From start, Trailer, ⋯); everything else goes in ⋯ (Claude). |
| **Detail, show** | Vertical season list + vertical virtualized episode list with 2-line summaries (Antigravity). Season routes land on their season, and focus is restored by episode key (Codex). |
| **Search** | Top field with native IME (Claude/Antigravity), parsed-query chips (Antigravity), Back/keyboard rules and captioned result rows (Codex). |
| **Player** | Gradient top band and bottom deck, no boxes (Claude/Antigravity). Labelled pills with their values, ⏮ ⏯ ⏭ (Claude). Options as a right drawer with a vertical category list + one value list, about 880 px wide, gold ✓ on the current choice (Codex's structure). Seek rules from Codex. Status chips in `--ok`/`--warn`. |
| **Colour & tokens** | Claude's neutral set (`#000` player and page base, `#16181B`/`#22252A` surfaces, warm-white text, white focus, gold for brand/progress/now), plus Antigravity's point: cards must sit visibly above the base. Text that must be read is ≥ 22 px (Codex's floor); only the caps micro-label may be 20 px. No lilac. |
| **Performance** | Claude's forbidden list with Chrome versions (flex `gap`, `inset`, `?.`/`??`, etc.) as a lint rule, plus `contain: strict` on fixed blocks. At most one aperture image plus one incoming. The budgets get checked on a Q60B with `ui/hud.js`. |
| **Build split** | Step 0 from Claude: split `app.css`, alias the old variables onto the new tokens, freeze shared primitives. Then Codex's three areas, which balance better than mine: Browse (home/library/search/row/grid/tile); Titles & watching (detail/info/player); Shell & system (spine, tokens, picker, settings, server, profiles, kids). `index.html`/`nav.js`/`router.js` stay frozen, with one integration step by the Shell owner (Antigravity). |

**Vote: 1. Claude (7/10) · 2. Codex (6.5/10) · 3. Antigravity (5.5/10)**
