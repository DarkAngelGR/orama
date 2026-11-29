<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="assets/brand/lockup-horizontal-dark-1920x640.png">
    <img src="assets/brand/lockup-horizontal-light-1920x640.png" alt="Orama" width="480">
  </picture>
</p>

<h3 align="center">The fast, good-looking way to watch Plex and Jellyfin on Samsung and LG TVs.</h3>

<p align="center">
  Opens in a second. Plays almost everything straight through the TV's hardware decoder.<br>
  Has the extras the official apps never got around to.
</p>

<p align="center">
  <a href="https://github.com/DarkAngelGR/orama/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/DarkAngelGR/orama?label=release&color=F5C451&style=flat-square"></a>
  <img alt="Works with Plex and Jellyfin" src="https://img.shields.io/badge/works%20with-Plex%20%C2%B7%20Jellyfin-171724?style=flat-square">
  <img alt="Samsung Tizen" src="https://img.shields.io/badge/Samsung-Tizen%206.5%2B-171724?style=flat-square">
  <img alt="LG webOS" src="https://img.shields.io/badge/LG-webOS%205%2B-171724?style=flat-square">
  <a href="LICENSE"><img alt="License: GPL-3.0" src="https://img.shields.io/badge/license-GPL--3.0-171724?style=flat-square"></a>
</p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="#installing-on-an-lg-tv">LG</a> ·
  <a href="#features">Features</a> ·
  <a href="#using-the-remote">Remote</a> ·
  <a href="#plex-or-jellyfin">Plex or Jellyfin</a> ·
  <a href="#optional-companions">Companions</a> ·
  <a href="#for-developers">Developers</a>
</p>

<p align="center">
  <img src="assets/readme/home.jpg" alt="Orama's home screen: Ratatouille in the header, Continue Watching below" width="880">
</p>
<p align="center">
  <img src="assets/readme/detail.jpg" alt="Casino Royale's page: ratings, play, trailer, quality, subtitles and cast" width="436">
  <img src="assets/readme/show.jpg" alt="Attack on Titan's page: play, shuffle, audio and subtitles, seasons, Top rated and episodes" width="436">
</p>
<p align="center">
  <img src="assets/readme/library.jpg" alt="The Movies library as a poster grid" width="880">
</p>

---

**Orama** (όραμα, Greek for *vision*) replaces the official Plex app on Samsung and LG smart TVs,
and speaks Jellyfin too. The official app can take up to a minute to open and lags on every key
press. Orama opens in about a second, scrolls smoothly, and lets the TV's own decoder do the
work, so your server barely notices you're watching.

## Install

You need a Samsung smart TV running Tizen 6.5 or newer (2022 models onward) and a Plex Media Server or
a Jellyfin server (10.8 or newer). Have an LG TV? See [Installing on an LG TV](#installing-on-an-lg-tv).

### Easiest: a release and Apps2Samsung

1. Download `Orama-x.y.z.wgt` from the **[latest release](https://github.com/DarkAngelGR/orama/releases/latest)**.
2. Turn on [Developer Mode](#developer-mode) on the TV.
3. Open [Apps2Samsung](https://github.com/Apps2Samsung/Apps2Samsung) (Windows, macOS or Linux),
   pick your TV and install the `.wgt`.
4. Open Orama, go to **[plex.tv/link](https://plex.tv/link)** on your phone and enter the code, or
   scan the QR code. Using Jellyfin? See [Signing in with Jellyfin](#signing-in-with-jellyfin).

Once it's installed, the optional [Orama installer](installer/) keeps it up to date from the TV.

### From source (macOS or Linux)

```sh
git clone https://github.com/DarkAngelGR/orama.git
cd orama
./scripts/setup.sh     # Samsung's command-line tools, finds the TV, creates a signing certificate
./scripts/deploy.sh    # builds, installs and opens Orama on the TV
```

`setup.sh` explains what to do if Developer Mode isn't on yet, and picks up where it left off
when you run it again.

<a id="developer-mode"></a>
<details>
<summary><b>Turning on Developer Mode</b></summary>

1. Press **Home** on the remote and open **Apps**.
2. On the Apps screen, type **1 2 3 4 5**. No number keys? Use the on-screen keypad (**123**).
3. Switch **Developer mode** to **On** and enter the IP address of the computer (or server) that
   will install apps.
4. Choose **OK**, then restart the TV: hold **Power** until it turns off and on again.

The Apps screen shows **Develop mode** at the top when it's on.
</details>

<details>
<summary><b>Troubleshooting</b></summary>

| Problem | Fix |
| --- | --- |
| Typing 12345 does nothing | Make sure you're on the **Apps** screen, and type quickly. |
| The TV isn't found | Turn it on and check it's on the same network as your computer. |
| "Can't reach the TV" when installing | Developer Mode must point at the installing machine's IP. Re-enter it and restart the TV. |
| The app disappeared | Firmware updates can remove sideloaded apps; install it again. |
| The sign-in code expired | Press **OK** on the sign-in screen for a new one. |
</details>

## Installing on an LG TV

You need an LG smart TV running webOS 5 or newer (2020 models onward), a computer on the same
network (Windows, macOS or Linux), and a Plex Media Server or a Jellyfin server (10.8 or newer).
LG only lets you add apps of your own in Developer Mode, which needs a free LG developer account.

### Easiest: a release and webOS Dev Manager

1. Download `Orama-x.y.z.ipk` from the **[latest release](https://github.com/DarkAngelGR/orama/releases/latest)**.
2. Turn on [Developer Mode](#lg-developer-mode) on the TV.
3. Install [webOS Dev Manager](https://github.com/webosbrew/dev-manager-desktop/releases/latest)
   on your computer and add the TV:
   - **Address:** the TV's IP address (**Settings › Network** on the TV shows it).
   - **Port:** `9922`. **User:** `prisoner`.
   - **Passphrase:** the 6 characters at the bottom left of the Developer Mode app on the TV
     (turn **Key Server** on first). Capitals matter.
4. Open the **Apps** tab in Dev Manager, choose to install a package, and pick the `.ipk`.
5. Open **Orama** from the TV's app list, go to **[plex.tv/link](https://plex.tv/link)** on your
   phone and enter the code, or scan the QR code. Using Jellyfin? See
   [Signing in with Jellyfin](#signing-in-with-jellyfin).

<a id="lg-developer-mode"></a>
<details>
<summary><b>Turning on Developer Mode (LG)</b></summary>

1. On your computer, create a free account at
   **[webostv.developer.lge.com](https://webostv.developer.lge.com)**.
2. On the TV, open the **LG Content Store**, search for **Developer Mode** and install it.
3. Open **Developer Mode**, sign in with that account, and switch **Dev Mode Status** to **On**.
   The TV restarts.
4. Open **Developer Mode** again and switch **Key Server** on while you add the TV to Dev Manager.
   You can turn it off afterwards.

Giving the TV a fixed IP address in your router saves re-adding it later.
</details>

### Keeping it installed and up to date

- **Developer Mode runs out.** The **Developer Mode** app shows the time left (**Remain Session**,
  1000 hours when you start). Open it and choose **Extend** now and then. If the time runs out,
  the TV removes Orama and you have to install it again. Dev Manager can also make a script that
  extends it for you on a schedule.
- **One TV per account.** Signing in to Developer Mode on a second TV switches it off on the first.
- **Updates.** **Settings › Updates** in Orama tells you when a new version is out. Install the new
  `.ipk` the same way; your sign-in and settings stay. Each release also carries a Homebrew Channel
  manifest, always at
  `https://github.com/DarkAngelGR/orama/releases/latest/download/com.darkangelgr.orama.manifest.json`.

<details>
<summary><b>With LG's command-line tools instead</b></summary>

```sh
npm install -g @webos-tools/cli
ares-setup-device                         # add: a name (e.g. tv), the TV's IP, port 9922, user prisoner
ares-novacom --device tv --getkey         # with Key Server on; enter the passphrase from the TV
ares-install --device tv Orama-x.y.z.ipk
ares-launch --device tv com.darkangelgr.orama
```

From a clone of this repository, set `WEBOS_DEVICE=tv` in `.env` and run
`./scripts/deploy.sh --webos` to build, install and open it (`--build-only` just writes
`build/Orama-<version>.ipk`).
</details>

<details>
<summary><b>Troubleshooting (LG)</b></summary>

| Problem | Fix |
| --- | --- |
| Dev Manager can't connect | Check the IP, port `9922` and user `prisoner`. Turn **Key Server** on and enter the passphrase again. |
| Orama disappeared | The Developer Mode time ran out, or you signed in on another TV. Turn it on again and reinstall. |
| Developer Mode isn't in the Content Store | Search for "Developer". Your TV needs webOS 5 or newer to run Orama anyway. |
| The sign-in code expired | Press **OK** on the sign-in screen for a new one. |
</details>

## Features

### Fast
- **Home in under a second**, smooth scrolling everywhere, search results as you type.
- **Direct play** through Samsung's hardware decoder. Only what the TV really can't play is
  converted, and the player says exactly what's happening: *Direct Play*, *Direct Stream* or
  *Transcoding*.
- A file the TV once refused is remembered, so next time it's converted straight away instead of
  failing first.
- Audio the TV can't play (like DTS) is swapped for another track in the same language when the
  file has one, so nothing needs converting.

### Made for watching
- **Pick before you play:** version, quality, audio and subtitles, or make Greek or English
  subtitles the default for everything.
- **Clear versions.** When a title has several files, each one is named for what it is, e.g.
  *Final Cut · 4K Dolby Vision* with *HEVC · TrueHD Atmos 7.1 · 58 GB* underneath. The player
  shows which one is on, you can switch mid-film, and Resume picks up the same file.
- **Skip intro and credits**, up next with your languages kept, and every show remembers the
  audio and subtitle languages you picked for it.
- **Sleep timer** (off, end of this title, 30, 60 or 90 minutes) from the player's options.
  It counts down on screen, and any key cancels it. After three episodes play on their own,
  *Still watching?* asks before a fourth; no answer in a minute stops.
- **Subtitles your way:** timing, size (up to Huge) and colour (white, greys, yellow).
- **Seek with pictures** (when Plex makes them: Settings › Library › *Generate video preview
  thumbnails*), ⏪ ⏩ to jump 30 seconds, and the previous or next episode one press away.
- **HDR-aware:** subtitles and controls dim slightly so white text doesn't glare.
- **Anime-aware:** Japanese audio with Greek (else English) subtitles, the full dialogue track
  rather than "Signs & Songs", and translated signs at the top of the screen.
- **Rich pages:** IMDb, Rotten Tomatoes and TMDB ratings, cast with photos, trailers and an *Extras* row (behind the scenes, deleted scenes, featurettes), the rest of
  a collection, episode descriptions, theme music and a full *More info* page.
- **Episodes your way:** a show's episodes by season, or every episode ranked by rating
  under *Top rated*. **Shuffle** plays a show's episodes in random order, and
  **Surprise me** in a movie library picks something you haven't watched yet.
- **Collections and playlists** from your server, browsable from each library.
- **Watchlist** on the side menu: everything you've queued, with what's ready to watch,
  what's downloading and what's still waiting.
- **Continue Watching that tells you things:** "S3 · E4 · 18m left". Hold OK on a poster or
  episode (Home, a library, search, or the episode list) to play from the start, open the
  show or season, mark it watched or unwatched, or remove it from Continue Watching.
- Each library remembers its sort, its all / unwatched filter, and any genre, year, resolution
  or content-rating filter, per profile.

### Made for your server
- **Smart search:** type what you're in the mood for, like *80s horror*, *unwatched comedies
  under 2 hours*, *best sci-fi shows* or *Keanu Reeves movies*, and get a row of matches from your
  library. Genres, decades, length, watched state and people; no AI involved.
- **What to watch next** suggests titles from your library after a movie or when you catch up on
  a series. Each viewer has a taste profile on the TV and a **For you** row on Home. Hold OK on a
  suggestion to choose **More like this** or **Not for me**. **Settings › AI recommendations**
  enables optional model ranking through a configured [Watchlist Sync companion](https://github.com/DarkAngelGR/watchlist-sync#optional-ai-ranking-for-orama).
- **Worth requesting** recommends missing movies and shows through Watchlist Sync. **Requests**
  tracks them until Plex or Jellyfin can play them. Use **Search again** on a tracked title
  when its files are still missing. **Settings › Auto-fetch movies** opts your viewer into the
  household’s automatic movie requests when the companion allows them.
- **Discover rows** on Home (with watchlist-sync): *Trending this week* and *Recommended for you*,
  only titles you don't have yet, each one press of OK away from being requested.
- **Search beyond your library:** find any movie or show and add it to your Plex Watchlist, or on
  Jellyfin, **Request** it straight into Sonarr/Radarr (with watchlist-sync).
- With [watchlist-sync](#optional-companions), Watchlist adds reach Sonarr and Radarr in seconds,
  and a *Downloading* row shows their progress live.
- Library scans show up on the home screen as they happen, and new media appears by itself.
  When a download then shows up in the library, Home says it is ready to watch and puts it
  first in Recently Added (or a *Just added* row, if the server has no such row).
- **Delete** a movie or show from its page (server owner only). With watchlist-sync it's removed
  from Radarr or Sonarr too, so it won't come back.
- With watchlist-sync and Bazarr: search for more subtitles from the TV, and a *Coming up* row
  shows episodes airing this week.

### Made for the household
- Plex Home profiles with PINs, and an optional *Who's watching?* at start. On Jellyfin,
  **Settings › User** opens the same picker: Quick Connect when the server allows it,
  otherwise a password. People who have already signed in on this TV switch straight back,
  and *Who's watching?* at start works for them too.
- **Watch Together** (Plex): press *Watch together* on a title, pick a Plex friend, and you both
  watch in sync, even if they're on Plex Web on a PC. Whoever pauses, plays or skips moves
  everyone. Invitations show up as a row at the top of Home. Uses Plex's own Watch Together
  service, which Plex keeps for its web app; based on the protocol notes in
  [plex-for-kodi](https://github.com/pannal/plex-for-kodi/pull/300).
  On Jellyfin the same button uses SyncPlay: start a group or join one, and open groups
  show on Home. Play, pause and seek stay together. A small drift is eased with playback
  speed when the TV allows it, otherwise with a short jump, and the group moves on to the
  next episode together. Sleep stops by leaving the group.
- **Kids mode** (this TV): Settings › Kids mode picks a maximum rating, from G / TV-Y up to
  TV-14, and a 4-digit PIN stored only as a salted hash. Titles above that rating are hidden
  on Home, in libraries, search, cast pages, collections and the Discover rows, and they will
  not play, including from Continue Watching or a Watch Together invite. Unrated titles stay
  hidden unless their library is marked as a kids library on that same page. Requesting and
  Delete are off. Leaving kids mode, switching profile, or signing out asks for the PIN.
- A seasonal look for the holidays, which you can turn off in Settings.
- Updates from GitHub Releases, installed from the TV itself with the optional
  [Orama installer](installer/).

## Using the remote

| Remote | What it does |
| --- | --- |
| Arrows / OK | Move around / select |
| Hold OK on a poster or episode | Play from the start, go to the show or season, mark watched / unwatched, remove from Continue Watching |
| Play/Pause | Play whatever is focused; pause and resume |
| Back | Go back (while watching, the first press hides the controls; on Home, asks before exiting) |
| ▲ while watching | Info bar: title, version, progress and how it's playing |
| ▼ while watching | Audio, subtitles, version, quality, chapters, previous / next episode |
| ◀ ▶ while watching | Seek 10 s; hold to go faster |
| ⏪ ⏩ while watching | Jump 30 s; hold to go faster |
| ⏮ ⏭ while watching | Previous / next episode (on remotes that have them) |
| CH ▲ / CH ▼ while watching | Subtitles on or off |
| ▲ from a library's first row | Sort, show all / unwatched, and filter by genre, year, resolution or rating |
| CH ▲ / CH ▼ in a library | Jump by letter |

Everything else lives in **Settings**, grouped into Account, Playback, Subtitles, Home &
recommendations, Appearance, Downloads & updates, and Advanced.

## Plex or Jellyfin

Orama looks and works the same with either server.

### Signing in with Jellyfin

On the sign-in screen, press **Down** and pick **Use a Jellyfin server instead**, then type your
server's address (for example `192.168.1.10`; port 8096 is added for you).

- **Quick Connect** on (Jellyfin › Dashboard › General): the TV shows a code. On your phone, open
  Jellyfin, go to your profile › **Quick Connect** and enter it.
- **Otherwise**, or if you press OK, sign in with your user name and password.

To switch back to Plex, use **Settings › Sign out**.

### What each server supports

| | Plex | Jellyfin |
|---|:---:|:---:|
| Home, libraries, search, resume, watched state | ✓ | ✓ |
| Direct play, converting only what the TV can't play | ✓ | ✓ |
| Subtitles (text drawn by Orama, pictures burned in) | ✓ | ✓ |
| Several versions of a title, clearly named | ✓ | ✓ |
| Skip intro / credits | ✓ | ✓ ¹ |
| Theme music, trailers, extras, cast, delete | ✓ | ✓ ² |
| watchlist-sync extras (downloads, collections, Bazarr subtitles) | ✓ | ✓ |
| Search outside your library and get it | ✓ Watchlist | ✓ Request ³ |
| Smart search, Discover rows | ✓ | ✓ |
| Watch Together | ✓ | ✓ SyncPlay |
| Switch user without signing out | ✓ PINs | ✓ |
| Preview pictures while seeking | ✓ | ✓ ⁴ |

¹ With media segments (Jellyfin 10.10+, e.g. the Intro Skipper plugin).
² Deleting needs an administrator.
³ Through watchlist-sync 1.3+, which searches Sonarr/Radarr and adds the title there.
⁴ From Jellyfin's trickplay images (Jellyfin 10.9+, turned on per library).

## Optional companions

Orama works on its own. Two small Docker services on your server add more, and they're found
automatically when they run on the same machine as Plex or Jellyfin.

| | |
| --- | --- |
| **[watchlist-sync](https://github.com/DarkAngelGR/watchlist-sync)** | Sends your household's and friends' Plex Watchlists to Sonarr and Radarr. Orama then syncs Watchlist adds instantly, shows download progress and upcoming episodes, lists the parts of a collection you're missing, searches Bazarr for subtitles, and removes deleted titles from Sonarr / Radarr. |
| **[Orama installer](installer/)** | Keeps Orama up to date: when a release is out, install it from **Settings › Updates** on the TV or from a web page on your phone. |

## Why it's fast

Samsung TVs only run web apps, but their web engine is quick if you treat it like a game engine:

- every animation is a GPU transform or fade, short, and skipped while a key is held (or all of
  them, with Settings › Animations off);
- lists recycle a fixed set of tiles;
- the focus ring stays still while content slides under it;
- a held key never queues up work;
- the server resizes every image to exactly the pixels on screen.

The biggest single win was the background: a full-screen CSS gradient took almost two seconds
to repaint on the TV's CPU, so it was replaced with a 2×2-pixel WebGL texture that the GPU
stretches for free.

<details>
<summary><b>Measurements</b> (2022 Samsung Q60B, Tizen 6.5)</summary>

| | Official Plex app | Orama |
| --- | --- | --- |
| Opening the app | about a minute | about a second |
| Typing in search | every letter lags | instant |
| Scrolling | stutters | about 50 fps, 17 ms median frame |

| Background renderer | fps while navigating | worst frame |
| --- | --- | --- |
| Full-screen CSS `radial-gradient` | 11 | 1,928 ms |
| 2×2 2D canvas, stretched by CSS | 20 | 207 ms |
| 2×2 WebGL canvas, stretched by the compositor | 49–50 | 80 ms |

On a real 3,952-item library, 98.7% of titles play without any transcoding.
**Settings › Performance overlay** shows the frame rate on your own TV.
</details>

## For developers

<details>
<summary><b>Project layout</b></summary>

```
app/            the TV app (plain ES modules, no framework)
  js/screens/   home, library, detail, player, search, settings, profiles…
  js/player/    track, version and quality choices, subtitles, seek previews
  js/ui/        rows, grids, tiles, pickers, image loader, backdrop, theme music
  js/plex/      plex.tv sign-in, Plex Media Server, Jellyfin, Discover, watchlist-sync, updates
  js/platform/  Tizen and webOS keys and device info, AVPlay / <video> player
installer/      the Orama installer (Docker)
scripts/        setup.sh, deploy.sh, make-logo.py
tools/          dev server, TV eval, network remote
```

The TV's browser (Chromium 85+ on Tizen 6.5+) runs ES modules natively, so the source runs
as is (dev builds ship it unchanged). Release builds pack it with esbuild (fetched by `npx`)
into one minified start-up file plus small pieces for the screens that load on first use
(search, settings, a person, the catalog, More info), with `<link rel="modulepreload">` for
what start-up needs. Without Node, `deploy.sh` ships the plain modules instead.
`./scripts/deploy.sh --webos` is the same build for LG, targeted at Chromium 68 (webOS 5)
and packaged as an `.ipk`.
</details>

<details>
<summary><b>Dev loop on the real TV</b></summary>

Chrome DevTools can't attach to a retail TV, so dev builds talk to a small server on your
computer. Put its `host:port` in `.env` as `DEV_HOST` (see `.env.example`), then:

```sh
node tools/devserver.mjs          # receives logs and perf samples from the TV (build/tv.log)
./scripts/deploy.sh --dev         # dev build: performance overlay, logging, remote control

tools/tvsend.sh keys=down,right,enter                             # press buttons
tools/tveval.sh 'document.title'                                  # run JS on the TV
tools/tveval.sh '__bench(["right","right","left","left"], 250)'   # frame stats while replaying keys
```

The dev server only accepts commands carrying the random secret in `build/dev-secret`, created
on first run and built into `--dev` builds.

The UI also runs in desktop Chrome: `./scripts/deploy.sh --build-only`, then serve `build/app/`
with any static server (it uses a `<video>` element instead of AVPlay there).

`node tools/screenshots.mjs` opens Home, the library and a title page against a mock
Jellyfin server and compares them with `tools/screens-baseline`. Those pictures are
produced on Ubuntu (the CI workflow's "update baselines" checkbox, or
`node tools/screenshots.mjs --update` on Linux). A Windows run will not match, because
the font and the WebGL backdrop differ. Playwright is not a dependency of this repo:
install it elsewhere and set `PLAYWRIGHT_MODULE` to its `index.js`.
</details>

<details>
<summary><b>Plex server notes</b></summary>

- Plex Media Server 1.42+ returns `400` for `start.m3u8` unless
  `/video/:/transcode/universal/decision` was called for the same session first.
- `X-Plex-Platform=Tizen` selects the server's profile for the official app, which rejects these
  transcode requests, so Orama identifies itself as `Samsung`. On LG it sends `LG` rather than
  `webOS`, for the same reason.
- Samsung TVs from 2018 on don't decode DTS themselves; Orama converts it unless
  **Settings › Audio formats** says your setup (e.g. a soundbar over eARC) can play it.
</details>

Found a bug? [Open an issue](https://github.com/DarkAngelGR/orama/issues/new/choose).

## Credits

Orama started as a fork of [SamSUCKS](https://github.com/rfaile313/samsucks) by rfaile313 and was
inspired by [plx-native](https://github.com/GLinnik21/plx-native), a native Plex client for LG TVs.

- Font: [Manrope](https://fonts.google.com/specimen/Manrope) (SIL Open Font License)
- QR codes: [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) by Kazuhiko Arase (MIT)
- Installs and updates: [Apps2Samsung](https://github.com/Apps2Samsung/Apps2Samsung)

## License

Orama is free software under the [GNU General Public License v3.0](LICENSE). It is a modified
version of SamSUCKS, copyright © 2026 rfaile313; changes copyright © 2026 Aggelos (DarkAngelGR).
You can use, study, change and share it; anything you distribute that's built on it must stay
open source under the same license.

<sub>Orama is an independent project, not made by, endorsed by or affiliated with Plex, Inc., the
Jellyfin project, Samsung or LG. "Plex" is a trademark of Plex, Inc., used only to say which media
servers Orama works with.</sub>
