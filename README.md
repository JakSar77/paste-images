# JakSar Paste Images

![JakSar Paste Images](dist/wp-assets/banner-772x250.png)

WordPress plugin: press **Ctrl+V** and a screenshot or copied image is in your post, page or Media Library.
Before the upload it gets a readable name and alt text, is scaled down, and can be cropped, marked and blurred.
Everything happens in the browser; nothing is sent anywhere but your own site.

Part of the JakSar plugin family, next to
[JakSar WebP & AVIF Converter](https://github.com/JakSar77/webp-avif-converter).

User documentation is in [`readme.txt`](readme.txt), the design of the code in
[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Development

No build step and no dependencies: copy the folder to `wp-content/plugins/jaksar-paste-images`.

| Task | Command |
|---|---|
| ZIP for WordPress.org | `powershell -NoProfile -ExecutionPolicy Bypass -File dist\build-zip.ps1` |
| Icon and banner PNGs | `powershell -NoProfile -ExecutionPolicy Bypass -File dist\wp-assets\build-pngs.ps1` |
| Translation template, after a string changed | `wp i18n make-pot . languages/jaksar-paste-images.pot --slug=jaksar-paste-images --exclude=dist,docs,.github,build,.wordpress-org` |
| Compiled translations, after a `.po` changed | `wp i18n make-mo languages/` |

## Releasing

1. The version has four places: the `Version:` header, `JAKSAR_PASTE_VERSION`, `Stable tag` in `readme.txt` and
   `$version` in `dist/build-zip.ps1`. Add the entry to `CHANGELOG.md` and to the readme.
2. The **first** version is submitted by hand: upload the ZIP at <https://wordpress.org/plugins/developers/add/>
   and wait for the review. The SVN repository exists only after approval.
3. Later versions: publish a GitHub Release with the tag `vX.Y.Z` on `main`. The workflow in
   `.github/workflows/deploy-wordpress-org.yml` checks it and, after your approval, commits it to WordPress.org.
   Its one-time setup is described at the top of that file.

## License

GPLv2 or later, see [`LICENSE`](LICENSE).
