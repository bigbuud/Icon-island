# Icon Island development notes

- Communicate in the language the project owner uses (Dutch or English).
- This fork is completely free: ten themes (Beach, Meadow, Aurora, Sky, Pasture, Forest, Lotus pond, Winter, Racetrack, Photo Sea) are all available. There are no locked themes, purchase UI or license checks. New themes are built on `prototype/kit.js` (the contract is described at the top of that file).
- Multi-monitor: one `WallpaperForm` per monitor (primary first). Icons are assigned to the monitor that contains their centre point. A monitor layout change rebuilds all windows. The tray item "Use all monitors" switches back to primary-only.
- The UI is English only.
- No account sign-in, purchase restore or automatic update checks; no licensing service, update manifest or store integration.
- Keep `themes.json`, parameter defaults (the `params` object in each theme's JS) and `i18n/en.json` consistent.
- After changing a theme, check icon movement, preview, pause and sharing. Canvases draw at actual pixel size and with fractional display sizes.
- The wallpaper runs permanently in the background; target 30 fps on integrated graphics. Cache static drawing, use local layers for small objects, and do not compute many objects per pixel in full-screen shaders.
- `prototype/thumbs/` holds the theme thumbnails.
- Build: `powershell -ExecutionPolicy Bypass -File host\build.ps1` produces `host/bin/IconIsland.exe`. A GitHub Actions workflow (`.github/workflows/build-windows.yml`) builds the installer and publishes it as the "latest" release.
- Browser preview: `node prototype\serve.mjs`, then open `http://localhost:5178/settings.html`.
- The Windows host is `host/DesktopHost.cs`. Changing theme HTML/JS does not require recompiling; use tray "Reload".
- Product name is `Icon Island`; data lives in `%LOCALAPPDATA%\IconIsland`, the install folder is `Programs\Icon Island`.
- Do not commit `host/bin/`, `host/lib/`, personal data, credentials or local paths.
- License: see `LICENSE`. Name and icon notes: `TRADEMARKS.md`.
- Photo Sea (`photos.html`/`photos.js`) shows the user's own photos as polaroids. The folder is a string param (`type: "folder"` in `themes.json`, picked via the host's folder dialog). The host maps it as `https://photos.local/`, scans it (jpg, png, webp, bmp, gif, avif; subfolders; max 6000) and sends `{t:'photos', base, ver, files}` to the wallpaper pages and the settings preview. Without a folder the theme draws generated sample pictures. Photos load with `crossOrigin` so snapshots/recordings keep working.
- Photo Sea can also use an online feed (`source` = 1, text param `feed`: a Flickr tag or any RSS/Atom photo feed URL). The host downloads it in the background (`Photos.Fetch`), takes the image URLs (media:content, enclosure, img), keeps a growing pool of up to 300 photos, refreshes every 10 minutes and sends the absolute URLs in the same `{t:'photos'}` message (`base` empty, `feed` set). A changed list for the same source is applied without resetting what is on screen.
- Photo Sea style and background: `style` (0 polaroid, 1 borderless) and `bgMode` (0 sea colour, 1 solid colour via `color`, 2 blurred photo via `bgDim`). `themes.json` params can carry `showIf: { key, values }` to hide a control unless another setting has one of those values; param types `folder`, `text` and `color` are handled in `settings.html`.
