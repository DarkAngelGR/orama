# Phase 2 tally (mechanical count, no new decisions)

| Voter | Claude | Codex | Antigravity |
|---|---|---|---|
| Antigravity | 8 | 6 | 7 |
| Codex | 7.5 | 8.5 | 8 |
| Claude | 7 | 6.5 | 5.5 |
| **Total** | **22.5** | 21 | 20.5 |
| Scores from the *other two* only | **15.5** | 12.5 | 13.5 |

Rule applied: where the three merged-direction sections disagree, majority (2 of 3) wins. Where all
three agree, it's settled. Highest-scored proposal (Claude) drafts SPEC.md; Codex and Antigravity
must sign off.

## Settled by all three
- Focus: white 4 px ring + dark moat, drawn as its own element (not `outline`), **no tile scale**,
  white-filled focused controls. Gold = brand, progress, "current" only. No dimming of unfocused rows.
- Colour: Claude's neutral warm-ink palette, with surfaces visibly above the base. No lilac.
  Readable text ≥ 22 px (only caps micro-labels may be 20 px).
- Detail: Antigravity's "How it plays on this TV" card (status in ok/warn colours, not gold);
  shows use a vertical season list + vertical episode list; focus restored by key (Codex).
- Player options: right drawer, category list + one value list (Codex structure).
- Tiles get captions underneath (Codex).
- Chromium 68 rules as a lint: no flex `gap`, no `inset`, no `?.`/`??`, etc.
- Build: Step 0 = behaviour-preserving split of `app.css` with old variables aliased; then three
  areas with exclusive file ownership; cross-review.

## Settled by majority
- **Navigation shell: top bar** (Antigravity + Codex) over left spine (Claude). Labelled
  destinations (Home, Libraries picker for dynamic sections, Search, Watchlist, Settings, Server
  when present, profile). Pushed screens get a `← Back · Origin` crumb.
- **Home art: bounded right-hand aperture** ≤ 1280×720, swapped after a ~250 ms rest (Claude +
  Codex) over full-bleed (Antigravity).
- **Home focus starts on the first Continue Watching tile**, OK resumes (Codex + Antigravity).
- **Area split** (Codex + Claude): A Shell & system (top bar, tokens, pickers, settings, server,
  profiles, kids, login); B Browse (home, library, search, watchlist, catalog, person,
  row/grid/tile); C Titles & playback (detail, info, season, player, subtitles).
