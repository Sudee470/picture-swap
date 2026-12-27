# Convert My Picture

A static website with tools for pictures, PDFs and Word files. Everything runs in the browser, so files are never uploaded.

**Opens:** PNG, JPG, WebP, SVG, GIF (first frame), BMP, ICO, AVIF, and HEIC in Safari
**Saves:** PNG, JPG, WebP, SVG, PDF, ICO, BMP

## Features

- PNG or JPG to SVG, traced into real shapes, with settings for logos, photos and black and white
- SVG to PNG at any size without blurring
- Before and after comparison slider
- Crop with a draggable frame, or to a set shape for posts and stories
- Keep JPG and WebP files under a size you choose
- Remove a plain background and save a see-through picture
- Passport and visa photos with head size guides, and print sheets with cutting marks
- Set an exact size in pixels, mm, cm or inches, or use a ready-made print or social media size
- Resize, rotate, flip, adjust brightness, contrast and colour, or add a watermark
- Turn PDFs into pictures, and join, split, reorder, turn or shrink PDFs
- Word (.docx) and text files to PDF, with selectable text, through the browser’s own “Save as PDF”
- PDF to Word or plain text (words, headings and page breaks, without pictures or layout)
- Page numbers and stamps for PDFs
- Convert many pictures at once and download them as a ZIP or a single PDF

## Run it

There is nothing to install or build. From this folder:

    python3 -m http.server 8000

Then open http://localhost:8000. To host it, upload the folder to any static host.

## Files

| File | What it does |
|---|---|
| `index.html`, `style.css` | The page and its design |
| `privacy.html` | What happens to visitors’ pictures and data |
| `passport.html`, `passport.js` | The passport photo maker |
| `pdf.html`, `pdf-tool.js` | The PDF tools |
| `word.html`, `word-tool.js` | Word to PDF: draws the document, breaks it into pages and prints it |
| `about.html`, `png-or-jpg.html`, `shrink-a-photo.html`, `passport-photo-tips.html` | About page and guides |
| `pdf-to-jpg.html`, `png-to-svg.html` and 11 more | One page for each popular tool, written by `make-pages.py` |
| `make-pages.py` | Makes those pages, the search tags on every page, and `sitemap.xml`. Run it after changing `index.html` or `pdf.html` |
| `sitemap.xml`, `robots.txt` | Help search engines find the pages |
| `ads.txt` | Tells advertisers which AdSense account belongs to this site |
| `404.html` | Shown for addresses that don’t exist |
| `common.js` | Code shared by the tools |
| `vendor/` | [PDF.js](https://github.com/mozilla/pdf.js) 4.10.38 (Apache 2.0) and [pdf-lib](https://github.com/Hopding/pdf-lib) 1.17.1 (MIT), [docx-preview](https://github.com/VolodymyrBaydalka/docxjs) 0.4.1 (Apache 2.0) and [JSZip](https://github.com/Stuk/jszip) 3.10.2 (MIT), with their licences |
| `app.js` | Opening, converting and saving pictures |
| `trace.js` | Turns pixels into SVG shapes |
| `font.woff2` | Red Hat Display, SIL Open Font License |
