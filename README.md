# Picture Swap

A static website that converts pictures between formats. Everything runs in the browser, so pictures are never uploaded.

**Opens:** PNG, JPG, WebP, SVG, GIF (first frame), BMP, ICO, AVIF, and HEIC in Safari
**Saves:** PNG, JPG, WebP, SVG, PDF, ICO, BMP

## Features

- PNG or JPG to SVG, traced into real shapes, with settings for logos, photos and black and white
- SVG to PNG at any size without blurring
- Before and after comparison slider
- Resize, rotate, flip, fill the background, or make a picture grey
- Convert many pictures at once and download them as a ZIP or a single PDF

## Run it

There is nothing to install or build. From this folder:

    python3 -m http.server 8000

Then open http://localhost:8000. To host it, upload the folder to any static host.

## Files

| File | What it does |
|---|---|
| `index.html`, `style.css` | The page and its design |
| `app.js` | Opening, converting and saving pictures |
| `trace.js` | Turns pixels into SVG shapes |
| `font.woff2` | Red Hat Display, SIL Open Font License |
