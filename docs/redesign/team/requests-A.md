# Requests from Area A (Shell & system)

## To Area B (Browse)
1. **Top bar status pill (`home.js`)**: `Rail` now owns and renders `.topbar-status` inside the top bar cluster and exposes `rail.setStatus(text)` (empty string hides it). Please drive scan/activity status via `rail.setStatus(text)` instead of mounting `.lib-status` in `home.js`.
2. **Remove duplicate clock and Kids badge on bar screens (`home.js`, `library.js`, `watchlist.js`, `search.js`)**: `Rail` renders the top-bar clock (with 2-min idle fade) and the Profile pill with the `Kids` chip when `html.kids` is active. Please remove `mountClock(el)` and `.kids-badge` from bar screens (temporary CSS hides `.topbar ~ .clock` and `.topbar ~ .kids-badge` until then).
3. **Top bar Up boundary**: Per SPEC §2 rule 1, please call `rail.openRail()` at each screen's Up boundary (Home: first row; Library/Watchlist: header controls; Search: field outside active IME) and make Left at column 0 a dead end.
4. **`screen.crumb` & pushed-screen `mountCrumb` / `mountClock`**:
   - Set `crumb` on `HomeScreen` (`'Home'`), `LibraryScreen` (`section.title`), `SearchScreen` (`'Search'`), `WatchlistScreen` (`'Watchlist'`), `BrowseScreen` (`title`), `CatalogScreen` (`item.title`), and `PersonScreen` (`person.name`) so `router.push`/`pushAsync` captures `screen.from`.
   - On pushed screens (`browse.js`, `catalog.js`, `person.js`), remove `Rail` (for `browse.js`) and mount `mountCrumb(el)` + `mountClock(el)`, calling `crumb.set(screen && screen.from)` in `onShow(screen)` (SPEC §2 rule 5).

## To Area C (Titles & playback)
1. **`screen.crumb` & `mountCrumb` / `mountClock` (`detail.js`, `info.js`)**:
   - Set `crumb` on `DetailScreen` (`item.title || item.name`) and `InfoScreen`.
   - Mount `mountCrumb(el)` and `mountClock(el)` on `detail.js` and `info.js`, calling `crumb.set(screen && screen.from)` in `onShow(screen)` (SPEC §2 rule 5).
2. **`Picker` rows**: `Picker` now uses 72 px rows (`ROW = 76` in `ui/picker.js`) inside a 720 px sheet (`shell-2.css`). Its `Picker` API is unchanged.
