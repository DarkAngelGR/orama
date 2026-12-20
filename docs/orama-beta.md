# Orama Beta

Install Orama Beta alongside Orama to try the redesigned TV interface. Look for the gold launcher tile marked **BETA**. Keep the existing Orama app installed.

| TV | Choose this file | Installer |
| --- | --- | --- |
| Samsung Tizen 6.5+ | `Orama-Beta-0.32.5.wgt` | Select the local widget in [Apps2Samsung](https://github.com/Apps2Samsung/Apps2Samsung). It handles signing for the TV. |
| LG webOS 5+ | `Orama-Beta-0.32.5.ipk` | Open **Apps** in [webOS Dev Manager](https://github.com/webosbrew/dev-manager-desktop) and install the local package. |

Use the same [Samsung](../README.md#samsung-developer-mode) or [LG](../README.md#lg-developer-mode) Developer Mode setup as for Orama. If an installer asks to replace the regular Orama app, cancel and check the package name.

## First launch

Sign in again. Beta keeps a separate device ID, login, preferences and local cache. Set up any local Kids mode restrictions separately before children use Beta. Using the same Plex or Jellyfin profile still shares server data such as watch history and playback progress.

Beta updates are manual. Install a newer **Orama Beta** package over the previous Beta using the same installer. Regular Orama continues to use its existing update process. To remove the test build, uninstall only **Orama Beta**.

## Building locally

Run from the repository root with Node.js, npm and zip installed. These commands create both packages without connecting to a TV.

```sh
./scripts/deploy.sh --beta --build-only
version=$(sed -n 's/.*widget.* version="\([^"]*\)".*/\1/p' build/app-beta/config.xml)
rm -f "build/Orama-Beta-$version.wgt"
(cd build/app-beta && zip -q -X -r "../Orama-Beta-$version.wgt" .)
./scripts/deploy.sh --beta --webos --build-only
```

The two files are in `build/`. Samsung uses package `OramaBeta1` and application `OramaBeta1.OramaBeta`. LG uses `com.darkangelgr.orama.beta`. Keep those identifiers unchanged between Beta releases.
