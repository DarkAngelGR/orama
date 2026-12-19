# Orama redesign — team brief

The owner asked three AI developers — **Claude, Codex and Antigravity** — to redesign the Orama TV
app from the ground up, working together as equals. Nobody leads; the owner is the only boss and
will not answer questions. Disagreements are settled between the three of you, in writing, in this
folder.

## The product
Orama (`app/`) is a Plex + Jellyfin client for Samsung Tizen 6.5+ and LG webOS 5+ TVs. 1920×1080,
remote control only (arrows, OK, back, color keys), plain ES modules, no framework. Its selling
point is speed: home in ~1 s, ~50 fps scrolling on a 2022 mid-range TV (Chromium 68–85). Read
`README.md`, `app/css/app.css`, `app/js/ui/*`, and the screens in `app/js/screens/*`.

## Earlier attempts (inspiration only)
Nine mockups exist, none chosen: `docs/redesign/*.html`, `docs/redesign/oled/*.html`,
`docs/redesign/round3/*.html` (open in a browser; keys 1-9 switch screens). Owner feedback so far:
round 1 Claude and Codex looked too similar. Take what is good, don't just repeat any of them.

## Hard constraints
- Must stay fast on a weak TV: no heavy blur/backdrop-filter over large areas, no layout-thrashing
  animation, transforms/opacity only, few large images at once.
- 10-foot UI: readable from a sofa, one obvious focus at all times, everything reachable by D-pad.
- Keep every existing feature (profiles, kids mode, watch together, watchlist, server, settings,
  subtitles, player options…). This is a visual and interaction redesign, not a feature cut.
- Keep the Orama brand mark (gold `#F5C451` double chevron) unless the team agrees to change it.

## Process
1. **Proposals** — each writes `team/proposal-<name>.md`.
2. **Critique** — each reads the other two and writes `team/critique-<name>.md` with a ranked vote.
3. **Spec** — merged into `team/SPEC.md`, signed off by all three.
4. **Build** — split by area, each in its own worktree, on branch `redesign/team`.
5. **Cross-review** — everyone reviews someone else's code; fixes; tests and screenshots pass.
