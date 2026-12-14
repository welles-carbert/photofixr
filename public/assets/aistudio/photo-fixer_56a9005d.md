# New site: no-upload photo fixer

**Who would search for it:** an iPhone user who can't open or send a HEIC photo ("heic to jpg"), someone who saved a web image that won't open ("webp to png"), a form or upload limit that rejects a big photo ("image size reducer"), a Marketplace or eBay seller who doesn't want their home location in the photo ("remove location from photo").

**The edge:** most of the sites ranking for "heic to jpg" upload your photo to their server (open-gaps-2026-12.md, live SERP check 2026-12-14). This one does everything in the browser. The photo never leaves the device, and the page says so in plain words.

**Shape (Welles, 2026-12-14):** people search, land, it works instantly, simple and visual, they get the file and leave.

## How to start it (one paste)
1. Open a new chat in Google AI Studio. Use **Chat**, not **Build** (Build makes a React app).
2. Attach `site-kit/site-kit.zip`.
3. Paste the block from `site-kit/master-prompt.md` into **System instructions**.
4. Paste the block below into the chat.
5. It replies with a plan. Change anything, or type `go`. If a reply gets cut off, type `continue`.
6. On GitHub, make a new **public** repo (suggested name `photo-fixer`). Public is needed for free GitHub Pages.
7. Push the files from AI Studio, then upload the two files from project files `photo-fixer/vendor/` (`heic-to.js` and `LICENSE`) into `docs/assets/vendor/` in the repo. AI Studio can't write that file: it's a 3.2 MB compiled decoder.
8. Tell Claude it's pushed. Claude reviews.

```
IDEA: A free one-page photo fixer that runs entirely in the browser. Someone has a photo that is the wrong format, too big, or carries their location, and they need a normal JPG (or PNG) right now. They drop it in, see the result, download it and leave. The photo is never uploaded anywhere: all the work happens on their device. That is the whole point of the site and the page says it in one plain line near the tool.

THE TOOL (one shared tool, used on every page)
- A big drop zone that also opens the file picker on tap. Takes several files at once. Accepts HEIC, HEIF, JPG, PNG, WebP, AVIF, GIF (first frame) and BMP.
- Three simple controls under it, with sensible defaults so most people never touch them:
  1. Save as: JPG (default), PNG, WebP.
  2. Size: Original, Large (2048px long side), Medium (1280px), Small (800px). Never upscale.
  3. Quality slider for JPG and WebP (default 85).
- Location and camera data are always removed. Re-encoding through a canvas drops all of it. Before converting, read JPG files' EXIF in plain JavaScript (a small hand-written APP1 reader, no library) and show what was found per file: "Location found: yes" or "no", and the camera make/model if present. After: "Removed". For other formats just show "Removed on save". Respect the photo's rotation so nothing comes out sideways (createImageBitmap with imageOrientation "from-image").
- Results appear as a list of cards: small thumbnail, file name, old size -> new size with the percent saved, the location line above, and a Download button. On phones, if navigator.canShare with files is supported, add a Save/Share button that opens the phone's share sheet. Output file names: original name with the new extension.
- One "Start over" link. No accounts, no email, no limits, no watermark.
- HEIC/HEIF: Chrome and Firefox can't decode it natively. Use the decoder at docs/assets/vendor/heic-to.js (the IIFE build of the heic-to library, which I will add myself; do not write it, just load it). It exposes a global HeicTo: `await HeicTo.isHeic(blob)` and `await HeicTo({ blob, type: "image/png" })`. Decode HEIC to PNG with it first, then run the normal resize/encode path. Load the script only when needed: on the two HEIC pages, load it right after the page finishes loading; on every other page, load it the first time a HEIC file is dropped, and show "Getting the HEIC decoder ready…" while it loads.
- If the browser can't encode WebP (canvas.toBlob returns a PNG instead), fall back to JPG for that file and say so on its card.
- If a file fails, show a short plain error on its card and keep going with the rest.
- Show a small "Works offline once this page has loaded" line. It is true because nothing is sent to a server.

PAGES (each one is its own page for one search, so it can rank for it)
Every page uses the same tool with a different preset, has its own visible H1 written the way people search, a 2 to 3 sentence intro, the tool, then 150 to 300 words of real help, then a FAQ of 3 to 5 questions people actually ask, with FAQPage JSON-LD.
1. index.html: "Fix any photo: convert, shrink and remove location". Preset: JPG, Original. Below the tool, a plain list linking to every other page.
2. heic-to-jpg.html: "HEIC to JPG". Explain what HEIC is, why iPhones use it, and how to make the iPhone save JPG instead (Settings > Camera > Formats > Most Compatible).
3. heic-to-png.html: "HEIC to PNG".
4. webp-to-png.html: "WebP to PNG". Why saved web images come out as WebP.
5. webp-to-jpg.html: "WebP to JPG".
6. png-to-jpg.html: "PNG to JPG". When PNG is the better choice (screenshots, sharp text, transparency) and that transparent areas turn white in a JPG.
7. avif-to-jpg.html: "AVIF to JPG".
8. compress-image.html: "Image size reducer". Preset: JPG, Large, quality 75. Help text: how to get under an upload limit (smaller size, lower quality), what quality loss looks like.
9. remove-photo-location.html: "Remove location from a photo". Preset: JPG, Original. Help text: what EXIF and GPS data are, who can see it, why sellers and people posting online remove it, and an honest note that many big platforms strip it on upload already but email, messages and file shares may not.
- Header menu, at most 5 links: HEIC to JPG, WebP to PNG, Shrink, Remove location, All tools (index). The other pages are linked from the index list and a small "Other tools" list at the foot of each page.
- Trust pages from the kit: about, contact, disclosure, privacy, linked in the footer. Contact email: straight.up.biz@outlook.com (use this in place of {{CONTACT_EMAIL}}). The privacy page says clearly that photos are processed in the browser and never uploaded, and separately that ads (once added) may use cookies.

SEARCH WORDING (visible text only)
- Put the real search words in visible places: the title tag, H1, meta description, the intro, FAQ questions, and a small visible "Also called:" line under each H1 (for example "HEIC to JPEG, HEIC converter, convert iPhone photo to JPG"). Write them so they read naturally.
- No hidden text, no text the same colour as the background, no keyword lists, no stuffing. Google treats hidden text as spam and it would put the whole site and the ads account at risk.

MONEY
- Ads only. No affiliate links on this site.
- AD SPOT positions on each tool page: one between the results area and the help text, one between the help text and the FAQ. Never inside the drop zone or results list, never next to the Download button. The tool must sit above the first ad on phones. Trust pages have no ads.

BUILD RULES FOR THIS SITE: plain HTML, CSS and JavaScript only, in a docs/ folder that works on GitHub Pages as is. No React, no Vite, no npm, no build step, no web fonts, no server, no paid API, and no outside libraries except the heic-to.js file I add to docs/assets/vendor/. Never load anything from a CDN. One shared script, docs/assets/fixer.js, holds the tool; each page sets its preset with data attributes on the tool's container. Use the tool-hub template with the kit's style.css: white background, system fonts, one accent colour, nothing that looks AI-made. The drop zone is the visual centre of each page: large, clear, with a thin dashed border and one line of text, no illustrations. Mobile first, tap targets at least 44px. Keep it fast: no images on the pages besides the user's own thumbnails. Every page gets title, meta description, canonical, Open Graph and JSON-LD (WebApplication plus FAQPage). Add all pages to sitemap.xml. Site address: https://welles-carbert.github.io/photo-fixer/. Do not copy any existing site.
```

## Idea check (Claude, 14 Dec 2026)

Template: tool-hub, one shared tool, 9 search pages

| # | Check | Answer | Pass? |
|---|---|---|---|
| 1 | Who searches for it? | heic to jpg 246k (KD 41), webp to png 165k (KD 27), heic to png 49.5k, avif to jpg 33.1k, image size reducer 22.2k, metadata remover 8.1k (US, DataForSEO, from research/open-gaps-2026-12.md and one-page-tools-2026-12.md) | Yes |
| 2 | Does the page give the answer itself? | Yes, the fixed file | Yes |
| 3 | How does it earn? | Ads only. CPC $2-4.6 per the one-page-tools research | Yes |
| 4 | Static only? | Yes. Canvas does the encoding; heic-to (libheif compiled to JS) does HEIC | Yes |
| 5 | Small first version? | 1 tool, 9 preset pages, trust pages | Yes |

## HEIC check (done 14 Dec 2026)
- Chrome, Firefox and Edge can't open HEIC natively; Safari 17+ and iOS 17+ can ([caniuse heif data](https://github.com/Fyrd/caniuse/blob/main/features-json/heif.json)). So a decoder is needed.
- **heic-to 1.6.7** ([npm](https://www.npmjs.com/package/heic-to), [GitHub](https://github.com/hoppergee/heic-to)), updated 27 Oct 2026, wraps libheif. Claude ran its IIFE build in headless Chromium on a test HEIC: it detected HEIC and produced a correct 400x300 JPG. **Not yet tested on a real iPhone photo**; that gets checked in review.
- Size: 3.2 MB (about 790 KB gzipped). That's why it loads only on HEIC pages or when a HEIC is dropped.
- License: LGPL-3.0. Fine to ship the unmodified file as its own script; keep its LICENSE file next to it (already in `photo-fixer/vendor/`).
- File copied to project files: `photo-fixer/vendor/heic-to.js` (sha256 99e4d122…72634b3) + `LICENSE`.

## Flags
- Hidden keyword text breaks Google's spam policy and can sink the AdSense account across all sites, so the prompt puts search words only in visible spots (title, H1, "Also called" line, FAQ).
- "heic to jpg" is KD 41, the hardest term here. The smaller pages (avif to jpg, heic to png, KD 2) are the realistic early wins.
- Safari may not encode WebP from a canvas; the prompt makes it fall back to JPG and say so.
