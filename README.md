<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="assets/brand/lockup-horizontal-dark-1920x640.png">
    <img src="assets/brand/lockup-horizontal-light-1920x640.png" alt="Orama" width="420">
  </picture>
</p>

<h3 align="center">Plex and Jellyfin for Samsung and LG TVs, the way it should feel.</h3>

<p align="center">
  Opens in a second · Plays almost everything natively · Free and open source
</p>

<p align="center">
  <a href="https://github.com/DarkAngelGR/orama/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/DarkAngelGR/orama?label=release&color=F5C451&labelColor=2A2C31&style=for-the-badge"></a>
  <img alt="Plex and Jellyfin" src="https://img.shields.io/badge/Plex%20%C2%B7%20Jellyfin-1C1D21?labelColor=2A2C31&style=for-the-badge">
  <img alt="Samsung Tizen 6.5+" src="https://img.shields.io/badge/Samsung-Tizen%206.5%2B-1C1D21?labelColor=2A2C31&style=for-the-badge">
  <img alt="LG webOS 5+" src="https://img.shields.io/badge/LG-webOS%205%2B-1C1D21?labelColor=2A2C31&style=for-the-badge">
  <a href="LICENSE"><img alt="License GPL-3.0" src="https://img.shields.io/badge/license-GPL--3.0-1C1D21?labelColor=2A2C31&style=for-the-badge"></a>
</p>

<p align="center">
  <a href="https://github.com/DarkAngelGR/orama/releases/latest"><b>Download</b></a> &nbsp;·&nbsp;
  <a href="#install-on-a-samsung-tv">Samsung</a> &nbsp;·&nbsp;
  <a href="#install-on-an-lg-tv">LG</a> &nbsp;·&nbsp;
  <a href="#features">Features</a> &nbsp;·&nbsp;
  <a href="#plex-or-jellyfin">Plex or Jellyfin</a> &nbsp;·&nbsp;
  <a href="#for-developers">Developers</a>
</p>

<br>

<p align="center">
  <img src="assets/readme/home.jpg" alt="Orama's home screen: Ratatouille in the header, Continue Watching below" width="900">
</p>

<br>

**Orama** (όραμα, Greek for *vision*) is a replacement for the official Plex app on Samsung and
LG smart TVs, and it speaks Jellyfin too. The official app can take a minute to open and lags on
every key press. Orama opens in about a second, scrolls smoothly, and lets the TV's own hardware
decoder do the work, so your server barely notices you're watching.

<table>
  <tr>
    <td width="33%" valign="top">
      <h4>⚡&nbsp; Instant</h4>
      Home in under a second, smooth scrolling everywhere, and search results as you type, even on
      a 2022 mid-range TV.
    </td>
    <td width="33%" valign="top">
      <h4>🎞️&nbsp; Plays it as it is</h4>
      Direct play through the TV's decoder for 4K, HDR and surround. Only what the TV truly can't
      play is converted, and the player tells you which.
    </td>
    <td width="33%" valign="top">
      <h4>🏠&nbsp; Made for a household</h4>
      Profiles and PINs, Kids mode, Watch Together, a shared Watchlist, and recommendations for
      each person who watches.
    </td>
  </tr>
</table>

### Orama vs the official app

<sub>Measured on a 2022 Samsung Q60B (Tizen 6.5).</sub>

| | Official Plex app | **Orama** |
| --- | :---: | :---: |
| Opening the app | about a minute | **about a second** |
| Typing in search | every letter lags | **instant** |
| Scrolling | stutters | **~50 fps** |
| Titles that play without transcoding<br><sub>(a real 3,952-item library)</sub> | — | **98.7%** |

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="assets/readme/detail.jpg" alt="Casino Royale's page: ratings, play, trailer, quality, subtitles and cast"></td>
    <td width="50%"><img src="assets/readme/show.jpg" alt="Attack on Titan's page: play, shuffle, audio and subtitles, seasons, Top rated and episodes"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Movie pages</b>: ratings, versions, audio, subtitles and cast</sub></td>
    <td align="center"><sub><b>Show pages</b>: seasons, <i>Top rated</i> episodes and Shuffle</sub></td>
  </tr>
  <tr>
    <td colspan="2"><img src="assets/readme/library.jpg" alt="The Movies library as a poster grid"></td>
  </tr>
  <tr>
    <td colspan="2" align="center"><sub><b>Libraries</b>: sort, filter, collections, playlists, and a letter rail to jump through</sub></td>
  </tr>
</table>

## Features

> [!NOTE]
> This page describes `main`. Some of it is newer than the latest release: to get it now,
> [build from source](#install-on-a-samsung-tv). Features that go through Orama Server also need
> [Orama Server built from its `main`](https://github.com/DarkAngelGR/orama-server#the-38-alpha-on-main).

#### Watching
- **Pick before you play:** version, quality, audio and subtitles, or set your languages once for
  everything. Every show remembers the audio and subtitles you chose for it.
- **Clearly named versions:** *Final Cut · 4K Dolby Vision* with *HEVC · TrueHD Atmos 7.1 · 58 GB*
  underneath. Switch mid-film, and Resume picks up the same file.
- **Skip intro and credits**, up next, a **sleep timer**, and *Still watching?* after three
  episodes in a row.
- **Seek with pictures**, jump 30 seconds with rewind and fast-forward, and reach the previous or next episode in
  one press.
- **Subtitles your way:** timing, size and colour. Controls dim slightly over HDR so white text
  doesn't glare.
- **Anime-aware:** Japanese audio with your subtitles, the full dialogue track instead of
  *Signs & Songs*, and translated signs at the top of the screen.

#### Browsing
- **Rich pages** with IMDb, Rotten Tomatoes and TMDB ratings, cast photos, trailers, extras,
  theme music and the rest of a collection.
- **Episodes your way:** by season, or every episode ranked by rating under *Top rated*.
- **Shuffle** a show, or let **Surprise me** pick a film you haven't seen.
- **Collections and playlists** from your server, in every library.
- **Continue Watching that tells you things:** *S3 · E4 · 18m left*. Hold OK on any poster to
  play from the start, open the show, mark it watched or remove it.
- **Smart search:** type *80s horror*, *unwatched comedies under 2 hours* or *Keanu Reeves
  movies* and get matches from your library. No AI involved.
- **AI picks** (optional): describe what you're in the mood for and get a second row of titles
  to request. See [AI discovery](#ai-discovery).
- **Greek subtitles at a glance:** title pages say whether a version has full Greek subtitles.
- **Actor pages:** biography, birth facts and the titles your server doesn't have.
- Each library remembers its sort and filters, per profile.

#### Your server, and beyond it
- **Watchlist** on the side menu: what's ready to watch, what's downloading and what's waiting.
- **Search beyond your library:** add any film or show to your Plex Watchlist, or request it
  straight into Sonarr and Radarr on Jellyfin.
- **For you** and *What to watch next*, from a taste profile for each viewer, with optional AI
  ranking through [Orama Server](https://github.com/DarkAngelGR/orama-server#optional-ai-ranking-for-orama).
- **Discover rows:** *Trending this week* and *Recommended for you*, only titles you don't have
  yet, one press away from being requested.
- **Live library:** scans and downloads show up on Home as they happen, and a new arrival is
  marked ready to watch.
- **Lists, follows and requests** (Jellyfin, through Orama Server): your own named lists, what
  is available or waiting for approval, followed actors and directors, and an upcoming calendar.
- **Delete** a title from its page (server owner only), and from Sonarr or Radarr too.
- **Server**, for the owner: the health of the media server, what's downloading and what
  needs an update, with a few safe actions. Powered by MediaDash.

#### The household
- **Profiles:** Plex Home users with PINs and an optional *Who's watching?* at start; on
  Jellyfin, Quick Connect or a password, with quick switching between people.
- **Watch Together:** watch in sync with a Plex friend, even on Plex Web, or with a SyncPlay group
  on Jellyfin. Whoever pauses, plays or skips moves everyone.
- **Shared lists and Movie Night** (Jellyfin, through Orama Server): opt in to share a list,
  and see what more than one person wants to watch.
- **Kids mode:** a maximum rating and a PIN. Anything above it is hidden everywhere and won't
  play, and requesting and deleting are off.
- **Updates from the TV** with the optional [Orama Server](#orama-server), and a seasonal look
  for the holidays that you can turn off.

## AI discovery

Optional, and off unless you set it up. It needs
[Orama Server with the AI service](https://github.com/DarkAngelGR/orama-server/tree/main/recommendations).

- Home rows based on what you watched, description search, moods, and a slider for how
  adventurous the picks are.
- **Your taste** on a title you don't have: more like this, less like this, or hide it.
- **AI quality report:** how many picks were shown, opened and requested.

Orama sends your sign-in token only to an **HTTPS** Orama Server address with a certificate the
TV trusts, entered in **Settings › Download service**. Kids mode and restricted profiles get no
personalised AI results.

## Install on a Samsung TV

**You need** a Samsung smart TV with Tizen 6.5 or newer (2022 models onward) and a Plex Media
Server or a Jellyfin server (10.8 or newer).

1. Download `Orama-x.y.z.wgt` from the **[latest release](https://github.com/DarkAngelGR/orama/releases/latest)**.
2. Turn on [Developer Mode](#samsung-developer-mode) on the TV.
3. Open [Apps2Samsung](https://github.com/Apps2Samsung/Apps2Samsung) on Windows, macOS or Linux,
   pick your TV and install the `.wgt`.
4. Open Orama. Go to **[plex.tv/link](https://plex.tv/link)** on your phone and enter the code,
   or scan the QR code. Using Jellyfin? See [Signing in with Jellyfin](#signing-in-with-jellyfin).

The optional [Orama Server](#orama-server) keeps it up to date from then on.

<a id="samsung-developer-mode"></a>
<details>
<summary><b>Turning on Developer Mode</b></summary>
<br>

1. Press **Home** on the remote and open **Apps**.
2. On the Apps screen, type **1 2 3 4 5**. No number keys? Use the on-screen keypad (**123**).
3. Switch **Developer mode** to **On** and enter the IP address of the computer that will install
   apps.
4. Choose **OK**, then restart the TV: hold **Power** until it turns off and on again.

The Apps screen shows **Develop mode** at the top when it's on.
</details>

<details>
<summary><b>Building from source</b> (macOS or Linux)</summary>
<br>

```sh
git clone https://github.com/DarkAngelGR/orama.git
cd orama
./scripts/setup.sh     # Samsung's command-line tools, finds the TV, creates a signing certificate
./scripts/deploy.sh    # builds, installs and opens Orama on the TV
```

`setup.sh` explains what to do if Developer Mode isn't on yet, and picks up where it left off
when you run it again.
</details>

<details>
<summary><b>Troubleshooting</b></summary>
<br>

| Problem | Fix |
| --- | --- |
| Typing 12345 does nothing | Make sure you're on the **Apps** screen, and type quickly. |
| The TV isn't found | Turn it on and check it's on the same network as your computer. |
| "Can't reach the TV" when installing | Developer Mode must point at the installing computer's IP. Re-enter it and restart the TV. |
| The app disappeared | Firmware updates can remove sideloaded apps; install it again. |
| The sign-in code expired | Press **OK** on the sign-in screen for a new one. |
</details>

## Install on an LG TV

**You need** an LG smart TV with webOS 5 or newer (2020 models onward), a computer on the same
network, and a Plex Media Server or a Jellyfin server (10.8 or newer). LG only allows your own
apps in Developer Mode, which needs a free LG developer account.

1. Download `Orama-x.y.z.ipk` from the **[latest release](https://github.com/DarkAngelGR/orama/releases/latest)**.
2. Turn on [Developer Mode](#lg-developer-mode) on the TV.
3. Install [webOS Dev Manager](https://github.com/webosbrew/dev-manager-desktop/releases/latest)
   and add the TV: its IP address (**Settings › Network** on the TV), port `9922`, user
   `prisoner`, and the 6-character passphrase shown in the Developer Mode app (turn **Key Server**
   on first; capitals matter).
4. In Dev Manager's **Apps** tab, install the `.ipk`.
5. Open **Orama** and sign in at **[plex.tv/link](https://plex.tv/link)**, or with
   [Jellyfin](#signing-in-with-jellyfin).

> [!NOTE]
> Developer Mode lasts 1000 hours at a time. Open the **Developer Mode** app now and then and
> choose **Extend**, or the TV removes Orama. Signing in to Developer Mode on a second TV switches
> it off on the first.

<a id="lg-developer-mode"></a>
<details>
<summary><b>Turning on Developer Mode</b></summary>
<br>

1. On your computer, create a free account at **[webostv.developer.lge.com](https://webostv.developer.lge.com)**.
2. On the TV, open the **LG Content Store**, search for **Developer Mode** and install it.
3. Open **Developer Mode**, sign in, and switch **Dev Mode Status** to **On**. The TV restarts.
4. Open it again and switch **Key Server** on while you add the TV to Dev Manager. You can turn
   it off afterwards.

Giving the TV a fixed IP address in your router saves re-adding it later.
</details>

<details>
<summary><b>Updates and the Homebrew Channel</b></summary>
<br>

**Settings › Updates** in Orama tells you when a new version is out. Install the new `.ipk` the
same way; your sign-in and settings stay. Each release also carries a Homebrew Channel manifest,
always at
`https://github.com/DarkAngelGR/orama/releases/latest/download/com.darkangelgr.orama.manifest.json`.
</details>

<details>
<summary><b>With LG's command-line tools</b></summary>
<br>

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
<summary><b>Troubleshooting</b></summary>
<br>

| Problem | Fix |
| --- | --- |
| Dev Manager can't connect | Check the IP, port `9922` and user `prisoner`. Turn **Key Server** on and enter the passphrase again. |
| Orama disappeared | Developer Mode ran out, or you signed in on another TV. Turn it on again and reinstall. |
| Developer Mode isn't in the Content Store | Search for "Developer". Your TV needs webOS 5 or newer to run Orama anyway. |
| The sign-in code expired | Press **OK** on the sign-in screen for a new one. |
</details>

## Using the remote

| Button | What it does |
| --- | --- |
| **Arrows** / **OK** | Move around / select |
| **Up** from the top of a screen | Focus the navigation bar. Open Libraries to choose a library and press Down or Back to return to the screen |
| **OK** on Continue Watching | Resume on new installs. Upgrades keep your previous behavior. Change it in Settings → Playback |
| **Right** from the last title action | Choose version, quality, audio or subtitles in “How it plays on this TV” |
| **Down** on a show page | Browse seasons and episodes. Left returns to the season list |
| **Hold OK** on a poster | Play from the start, open the show or season, mark watched, remove from Continue Watching |
| **Play / Pause** | Play whatever is focused; pause and resume |
| **Back** | Go back. While watching, the first press hides the controls; on Home, it asks before exiting |
| **Up** while watching | Info bar: title, version, progress and how it's playing |
| **Down** while watching | Audio, subtitles, version, quality, chapters, previous / next episode |
| **Left / Right** while watching | Seek 10 s; hold to go faster |
| **Rewind / Fast-forward** while watching | Jump 30 s; hold to go faster |
| **Previous / Next** while watching | Previous / next episode, on remotes that have them |
| **CH + / CH −** while watching | Subtitles on or off |
| **CH + / CH −** in a library | Jump by letter |

Everything else lives in **Settings**, grouped into Account, Playback, Subtitles, Home &
recommendations, Appearance, Downloads & updates, and Advanced.

## Plex or Jellyfin

Orama looks and works the same with either server.

### Signing in with Jellyfin

On the sign-in screen, press **Down**, pick **Use a Jellyfin server instead**, and type your
server's address (for example `192.168.1.10`; port 8096 is added for you). If Quick Connect is
on, the TV shows a code to enter in Jellyfin on your phone (profile › **Quick Connect**);
otherwise, sign in with your user name and password. **Settings › Sign out** switches back to Plex.

### What each server supports

| | Plex | Jellyfin |
| --- | :---: | :---: |
| Home, libraries, search, resume, watched state | ✓ | ✓ |
| Direct play, converting only what the TV can't play | ✓ | ✓ |
| Subtitles (text drawn by Orama, pictures burned in) | ✓ | ✓ |
| Several versions of a title, clearly named | ✓ | ✓ |
| Skip intro / credits | ✓ | ✓ ¹ |
| Theme music, trailers, extras, cast, delete | ✓ | ✓ ² |
| Collections, playlists, Shuffle | ✓ | ✓ |
| Search outside your library and get it | ✓ Watchlist | ✓ Request ³ |
| Smart search, Discover rows | ✓ | ✓ |
| Watch Together | ✓ | ✓ SyncPlay |
| Switch user without signing out | ✓ PINs | ✓ |
| Preview pictures while seeking | ✓ | ✓ ⁴ |

<sub>¹ With media segments (Jellyfin 10.10+, e.g. the Intro Skipper plugin). ² Deleting needs an
administrator. ³ Through Orama Server, which adds the title to Sonarr or Radarr. ⁴ From
Jellyfin's trickplay images (Jellyfin 10.9+, turned on per library).</sub>

## Orama Server

Orama works on its own. **[Orama Server](https://github.com/DarkAngelGR/orama-server)** is an
optional Docker service for the machine that runs Plex or Jellyfin, where Orama finds it
automatically. It adds:

- **Requests:** your household's and friends' Watchlists go to Sonarr and Radarr, and Orama shows
  download progress, upcoming episodes and the missing parts of a collection.
- **Subtitles and cleanup:** searching Bazarr for subtitles from the TV, and removing deleted
  titles from Sonarr and Radarr so they don't come back.
- **Updates:** new Orama releases installed on a Samsung TV from **Settings › Updates**, or from
  its web page on your phone.

The owner's **Server** screen is powered by MediaDash on the same machine (port 8765).

It replaces the separate Watchlist Sync and Orama installer, and TVs that look for either keep
working.

## Why it's fast

TVs only run web apps, but their web engine is quick if you treat it like a game engine:

- every animation is a short GPU transform or fade, skipped while a key is held;
- lists recycle a fixed set of tiles, and the focus ring stays still while content slides under it;
- a held key never queues up work;
- the server resizes every image to exactly the pixels on screen.

The biggest single win was the background. A full-screen CSS gradient took almost two seconds to
repaint on the TV's CPU, so it became a 2×2-pixel WebGL texture that the GPU stretches for free.

<details>
<summary><b>Background renderer measurements</b></summary>
<br>

| Background renderer | fps while navigating | Worst frame |
| --- | :---: | :---: |
| Full-screen CSS `radial-gradient` | 11 | 1,928 ms |
| 2×2 2D canvas, stretched by CSS | 20 | 207 ms |
| 2×2 WebGL canvas, stretched by the compositor | 49–50 | 80 ms |

**Settings › Performance overlay** shows the frame rate on your own TV.
</details>

## For developers

<details>
<summary><b>Project layout</b></summary>
<br>

```
app/            the TV app (plain ES modules, no framework)
  js/screens/   home, library, detail, player, search, settings, server, watchlist…
  js/player/    track, version and quality choices, subtitles, seek previews
  js/ui/        rows, grids, tiles, pickers, image loader, backdrop, theme music
  js/plex/      plex.tv sign-in, Plex Media Server, Jellyfin, Discover, Orama Server, updates
  js/platform/  Tizen and webOS keys and device info, AVPlay / <video> player
installer/      a pointer to Orama Server, which replaced the standalone installer
scripts/        setup.sh, deploy.sh, make-logo.py
tools/          dev server, TV eval, network remote, tests, mock Jellyfin server
```

The TV's browser (Chromium 85+ on Tizen 6.5+) runs ES modules natively, so dev builds ship the
source unchanged. Release builds pack it with esbuild into one minified start-up file plus small
pieces for screens that load on first use. `./scripts/deploy.sh --webos` is the same build for
LG, targeted at Chromium 68 (webOS 5) and packaged as an `.ipk`.
</details>

<details>
<summary><b>Dev loop on a real TV</b></summary>
<br>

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
</details>

<details>
<summary><b>Tests and screenshots</b></summary>
<br>

`node --test tools/test-*.mjs` runs the unit tests. The UI also runs in desktop Chrome:
`./scripts/deploy.sh --build-only`, then serve `build/app/` with any static server.

`node tools/screenshots.mjs` uses a mock Jellyfin server to check both Continue Watching settings,
the navigation bar, library grid, movie playback choices and episode list. It compares nine
screenshots with `tools/screens-baseline`. Baselines are produced on Ubuntu (the CI
workflow's "update baselines" option), since fonts and WebGL differ on other systems. Playwright
is not a dependency of this repo: install it elsewhere and set `PLAYWRIGHT_MODULE` to its
`index.js`.
</details>

<details>
<summary><b>Plex server notes</b></summary>
<br>

- Plex Media Server 1.42+ returns `400` for `start.m3u8` unless
  `/video/:/transcode/universal/decision` was called for the same session first.
- `X-Plex-Platform=Tizen` selects the server's profile for the official app, which rejects these
  transcode requests, so Orama identifies itself as `Samsung`. On LG it sends `LG` rather than
  `webOS`, for the same reason.
- Samsung TVs from 2018 on don't decode DTS themselves; Orama converts it unless
  **Settings › Audio formats** says your setup (e.g. a soundbar over eARC) can play it.
</details>

Found a bug or have an idea? [Open an issue](https://github.com/DarkAngelGR/orama/issues/new/choose).

## Credits

Orama started as a fork of [SamSUCKS](https://github.com/rfaile313/samsucks) by rfaile313 and was
inspired by [plx-native](https://github.com/GLinnik21/plx-native), a native Plex client for LG TVs.
Watch Together builds on the protocol notes in [plex-for-kodi](https://github.com/pannal/plex-for-kodi/pull/300).

- Font: [Manrope](https://fonts.google.com/specimen/Manrope) (SIL Open Font License)
- QR codes: [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) by Kazuhiko Arase (MIT)
- Installs and updates: [Apps2Samsung](https://github.com/Apps2Samsung/Apps2Samsung)

## License

Orama is free software under the [GNU General Public License v3.0](LICENSE). It is a modified
version of SamSUCKS, copyright © 2026 rfaile313; changes copyright © 2026 Aggelos (DarkAngelGR).
You can use, study, change and share it; anything you distribute that's built on it must stay
open source under the same license.

<br>

<p align="center">
  <sub>Orama is an independent project, not made by, endorsed by or affiliated with Plex, Inc., the
  Jellyfin project, Samsung or LG. "Plex" is a trademark of Plex, Inc., used only to say which
  media servers Orama works with.</sub>
</p>
