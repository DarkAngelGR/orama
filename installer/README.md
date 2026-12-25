# The Orama installer has moved

The installer is now part of **[Orama Server](https://github.com/DarkAngelGR/orama-server)**,
together with what used to be Watchlist Sync: one Docker service and one web page for
Watchlist requests, downloads and Orama updates.

## Moving over

1. Set up Orama Server (see its README). It answers on port 8789. Set `INSTALLER_PORT=8790`
   if a TV still looks for the old installer on 8790.
2. Copy this installer's `data/apps2samsung` folder into Orama Server's data folder, or upload
   the Apps2Samsung certificate as a zip on Orama Server's **Updates** page.
3. Enter your TV's IP address under **Updates** on Orama Server's web page. Developer Mode on the
   TV keeps pointing at the same server.
4. Stop and remove the old installer container: `docker compose down` in this folder.
