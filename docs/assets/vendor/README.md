Place the unmodified `heic-to.js` (IIFE build of heic-to 1.6.7) and its `LICENSE` (LGPL-3.0) in this folder before publishing to GitHub Pages.

- `docs/assets/vendor/heic-to.js`
- `docs/assets/vendor/LICENSE`

The shared tool (`docs/assets/fixer.js`) loads `assets/vendor/heic-to.js` automatically after page load on `heic-to-jpg.html` and `heic-to-png.html`, and on demand the first time a HEIC or HEIF photo is dropped on any other page.
