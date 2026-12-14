# Notes before launch

## Required vendor files (manual upload)
- Add `heic-to.js` (IIFE build of `heic-to` 1.6.7) to `docs/assets/vendor/heic-to.js`.
- Add the LGPL-3.0 `LICENSE` file to `docs/assets/vendor/LICENSE`.

## Unverified items to double-check before launch
- Real iPhone `.HEIC` photo test with `docs/assets/vendor/heic-to.js` in Chrome, Firefox, Edge, and Safari (including portrait EXIF rotation).
- iPhone menu path mentioned on `docs/heic-to-jpg.html`: `Settings > Camera > Formats > Most Compatible` (verify on the current iOS release).
- Safari `canvas.toBlob` WebP fallback to JPG on macOS and iOS Safari (verify that Safari triggers the fallback notice cleanly).
- Mobile `navigator.canShare({ files: [file] })` Save / Share button behavior on iOS Safari and Android Chrome.
- Final site name: if renaming from `Photo Fixer`, find-and-replace `Photo Fixer` across `docs/*.html` (appears only in header brand link, footer copyright, `<title>` suffix, Open Graph `site_name`, and JSON-LD `name` fields).
- Ad network tags: replace the two empty `.ad-slot` placeholders (`AD SPOT 1 of 2` and `AD SPOT 2 of 2`) on the 9 tool pages once approved.
