# Area B integration requests

## Area A

- Expose `Rail.setStatus(text)` on the top bar. Home feeds the existing library scan activity message and an empty string when the scan clears. Display it in the non-focusable status pill with the spinner. Area B shows a bounded standalone pill against the Step 0 rail.
- Move the legacy Prompt field styling from `browse-3.css` to the redesigned Prompt in system CSS. Keep all existing Prompt input behavior. The compatibility selectors in Browse currently preserve Prompt on this branch.
- Remove any legacy `.rail-open .tile-grid.hot .tile-cap/.tile-sub` opacity rule and focus rules aimed at `.lib-sort` or `.search-bar` from shell CSS at integration. Browse owns the field/ring placement and full-opacity captions. Move the ring's shared moat shadow and instant focus visibility to `components.css` as specified.
- In the screenshot fixture, return a genuinely title-sorted list when Jellyfin is asked for `SortBy=SortName`. The current fixture emits duplicate disjoint letter buckets, which Browse treats as an invalid Jump index. Seed `ss.cwOpens` explicitly when testing saved Open the page, and test the clean-launch migration before setting mock login records.

## Area C

- In `player/options.js`, make `toggleCwOpens()` persist both values explicitly, using `store.set('cwOpens', cwOpens() === 'play' ? 'page' : 'play')`. Browse initializes `ss.cwOpens` and `ss.cwRedesignMigrated` before boot via the static Home import. The existing getter already reads both saved values correctly.
- Catalog mounts `.title-head`. Keep that shared header usable without a Detail body track, and keep the catalog-scoped geometry as the fallback until shared title styles are merged.
- Catalog shows a Trailer action when a matched library title has a playable server extra. For a title that is still absent, the current Discover/arr backends have no normalized, playable trailer source. If the title playback work provides a shared external-trailer API, expose a source lookup and an activation function for Catalog. Browse only offers actions with an available playback path.
