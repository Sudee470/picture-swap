#!/usr/bin/env python3
"""Writes the page for each tool, the search tags on every page, and sitemap.xml.
Run it after changing index.html, pdf.html or the text below:  python3 make-pages.py"""
import html, json, re

SITE = 'https://convertmypicture.pages.dev/'
NAME = 'Convert My Picture'

# file: (title, description). Titles also get the site name
PAGES = {
    'index.html': ('Free picture, PDF and Word converter', 'Free tools for pictures, PDFs and Word files. PNG to SVG, PDF to JPG, Word to PDF, passport photos, merge and compress PDFs. Your files are never uploaded.'),
    'pdf.html': ('Free PDF tools: convert, merge, split and compress', 'Turn PDF pages into JPG, PNG, Word or text. Merge, split, reorder and compress PDFs, and add page numbers or a stamp. Free, and your files are never uploaded.'),
    'word.html': ('Word to PDF converter, free', 'Turn a Word document (.docx) into a PDF for free. The text stays sharp and searchable, and your document is never uploaded.'),
    'passport.html': ('Passport photo maker, free', None),
    'png-or-jpg.html': ('PNG or JPG: which should I use?', None),
    'shrink-a-photo.html': ('How to shrink a photo for an upload form', None),
    'passport-photo-tips.html': ('How to take a passport photo at home', None),
    'about.html': ('About', None),
    'privacy.html': ('Privacy', None),
}

# Each tool page: template, job, title, description, heading, lead, steps, then notes as (heading, text)
TOOLS = {
    'pdf-to-jpg.html': ('pdf.html', 'jpg', 'PDF to JPG converter, free', 'Turn each PDF page into a JPG or PNG picture at 100, 150 or 300 dpi. Free, no account, and your PDF is never uploaded.',
        'PDF to JPG', 'Choose a PDF, then press “Download pictures”. You get one picture for each page.',
        ['Choose your PDF. Every page appears as a small preview.', 'Remove the pages you don’t need, or type the ones to keep, such as 1-3, 5.', 'Pick JPG or PNG and a quality, then press “Download pictures”. Several pages arrive together in a ZIP file.'],
        [('Which quality to pick', '150 dpi suits reading on a screen or sending in a message. Choose 300 dpi if the pictures will be printed or have small text. 100 dpi gives the smallest files.'),
         ('JPG or PNG?', 'JPG is smaller and works well for scans and pages with photos. PNG keeps letters and thin lines sharper, so it suits text and diagrams.'),
         ('What changes', 'The words become part of the picture, so they can’t be selected or searched any more. Keep the PDF if you need the text, or <a href="pdf-to-word.html">turn it into a Word file</a> instead.')]),
    'jpg-to-pdf.html': ('pdf.html', 'pictures', 'JPG to PDF converter, free', 'Combine JPG, PNG and other pictures into one PDF. Choose the order and paper size. Free, and your pictures are never uploaded.',
        'JPG to PDF', 'Choose your pictures, put them in order, then press “Download one PDF”.',
        ['Choose one or more pictures. JPG, PNG and WebP all work, and you can mix them.', 'Drag the pages into order, or use the Earlier and Later buttons. Turn any that are sideways.', 'Choose a paper size, then press “Download one PDF”.'],
        [('Which paper size to pick', '“Same size as the picture” leaves no white border and is best for reading on a screen. Choose A4 or Letter if someone will print it. The picture is centred with a small margin.'),
         ('Sending in a form or receipt', 'Photograph each page straight from above in even light, then crop away the table before you make the PDF. One PDF is easier to upload than six photos.'),
         ('If the PDF is too big', 'Phone photos are large, and so is a PDF full of them. Use <a href="compress-pdf.html">Compress a PDF</a> afterwards to bring the size down.')]),
    'merge-pdf.html': ('pdf.html', 'join-pdfs', 'Merge PDF files into one, free', 'Join several PDFs and pictures into one PDF, in the order you want. The text stays sharp and searchable. Free, with no upload.',
        'Merge PDFs', 'Choose your PDFs, put the pages in order, then press “Download one PDF”.',
        ['Choose all the PDFs you want to join. You can add pictures too.', 'Check the pages. Drag them into order, turn them, or remove the ones you don’t want.', 'Press “Download one PDF”.'],
        [('Nothing loses quality', 'Pages are copied as they are, not turned into pictures. Text stays searchable, and photos and drawings stay as sharp as they were.'),
         ('You can mix pages freely', 'Pages from different files don’t have to stay together. For example, put a signed page from one PDF into the middle of another, then remove the unsigned one.'),
         ('Good to check first', 'A PDF locked with a password has to be unlocked in the program that made it. Digital signatures stop being valid once files are joined, so keep the signed originals.')]),
    'split-pdf.html': ('pdf.html', 'split', 'Split a PDF or take out pages, free', 'Take pages out of a PDF, or save every page as its own file. Free, no account, and your PDF is never uploaded.',
        'Split a PDF', 'Choose a PDF. Keep only the pages you want, or press “One PDF for each page”.',
        ['Choose your PDF.', 'To take out some pages, type them under “Keep only some pages”, such as 2-4, 7, and press Keep.', 'Press “Download one PDF” for the pages you kept, or “One PDF for each page” to separate them all.'],
        [('Two ways to split', 'Use “Keep” to send someone just the pages that matter. Use “One PDF for each page” for a stack of invoices or certificates that were scanned together. You get a ZIP file with the pages numbered in order.'),
         ('Splitting into parts', 'Keep the first part and download it. Press Undo to bring the other pages back, then keep the next part.'),
         ('Your original is safe', 'The file on your device isn’t changed. Every download is a new copy.')]),
    'compress-pdf.html': ('pdf.html', 'shrink-pdf', 'Compress a PDF to a smaller size, free', 'Make a scanned PDF smaller for email or an upload form. See the size before and after. Free, and your PDF is never uploaded.',
        'Compress a PDF', 'Choose a PDF, pick a quality, then press “Download smaller PDF”.',
        ['Choose your PDF.', 'Remove any pages you don’t need. That makes it smaller without losing quality.', 'Pick a quality and press “Download smaller PDF”. The message shows the size before and after.'],
        [('When it helps most', 'Scans and phone photos saved as PDF often shrink a lot. A PDF that is mostly typed text is usually small already. If compressing would make your file bigger, this page says so and saves nothing.'),
         ('What you give up', 'Each page becomes a picture, so its text can’t be selected or searched afterwards. Keep the original for yourself and send the small copy.'),
         ('If it is still too big', 'Try “Small” or “Smallest”, then read the result at full size to make sure the text is clear. You can also <a href="split-pdf.html">split the PDF</a> and send it in parts.')]),
    'pdf-to-word.html': ('pdf.html', 'word', 'PDF to Word converter, free', 'Get the words out of a PDF and into an editable Word file (.docx) or plain text. Free, and your PDF is never uploaded.',
        'PDF to Word', 'Choose a PDF, then press “Download Word file”. You get the words, ready to edit.',
        ['Choose your PDF.', 'Remove the pages you don’t need.', 'Press “Download Word file”, or “Download plain text” if you only want to paste the words somewhere.'],
        [('What you get', 'The words, with headings, bold text and page breaks. Lines are joined back into paragraphs so you can edit them normally. The file opens in Word, Google Docs and Pages.'),
         ('What is left out', 'Pictures, tables, columns and exact positions. This is the right tool for reusing text, and the wrong one for making an identical copy of a designed page.'),
         ('Scanned PDFs', 'A scan is a photo of a page, so there are no words inside it to take out. If you can’t select the text in your PDF reader, this page can’t save it either.')]),
    'png-to-svg.html': ('index.html', 'png-to-svg', 'PNG to SVG converter, free', 'Turn a PNG or JPG into a real SVG made of shapes. Choose the colours and detail, and compare before and after. Free, with no upload.',
        'PNG to SVG', 'Redraw a logo or drawing as shapes that stay sharp at any size. Your picture never leaves this device.',
        ['Choose a PNG or JPG.', 'Pick a style: logo or drawing, poster-style photo, or black and white.', 'Adjust colours and detail while you compare it with the original, then download the SVG.'],
        [('What converts well', 'Logos, icons, signatures and flat drawings with clear edges. Start with the largest copy you have, because blurry edges turn into wobbly shapes.'),
         ('What doesn’t', 'Photos. They become a poster made of flat colours, which can look good but isn’t a sharper photo, and the file can be large.'),
         ('Getting cleaner shapes', 'Lower the number of colours first. A two-colour logo saved as a JPG often has dozens of in-between shades, and each one would become an extra shape.')]),
    'svg-to-png.html': ('index.html', 'svg-to-png', 'SVG to PNG converter, free', 'Turn an SVG into a sharp PNG at any size, with a see-through background. Convert several at once. Free, with no upload.',
        'SVG to PNG', 'Choose the size you need and get a sharp, see-through PNG. Your file never leaves this device.',
        ['Choose one or more SVG files.', 'Under Size, pick double, 4 times, a width in pixels, or an exact size.', 'Download the PNG, or all of them together as a ZIP file.'],
        [('Pick the size before you convert', 'An SVG has no fixed size, so a large PNG is as sharp as a small one. Making a small PNG bigger later will blur it. Convert again from the SVG instead.'),
         ('Keeping it see-through', 'Empty areas stay see-through in the PNG. If you need a solid background, tick “Fill see-through areas” and choose a colour.'),
         ('If the letters look different', 'Some SVGs use a font without including it. Ask the designer for a version with the text turned into outlines, and it will look the same everywhere.')]),
    'png-to-jpg.html': ('index.html', 'png-to-jpg', 'PNG to JPG converter, free', 'Turn PNG pictures into smaller JPG files. Set the quality or a size limit, and convert many at once. Free, with no upload.',
        'PNG to JPG', 'Get a smaller file that opens everywhere. Your picture never leaves this device.',
        ['Choose one or more PNG files.', 'Set the quality, or type the largest file size you can accept.', 'Compare it with the original, then download the JPG.'],
        [('See-through areas turn solid', 'JPG can’t be see-through. Empty areas are filled with white unless you choose another colour under Background.'),
         ('Which quality to pick', '85% looks the same as the original for most photos. Go lower only if you must get under a limit, and watch the edges of any text.'),
         ('When to stay with PNG', 'Screenshots, logos and pictures with text usually look better as PNG, and they may even be smaller. <a href="png-or-jpg.html">Read which one to use</a>.')]),
    'jpg-to-png.html': ('index.html', 'jpg-to-png', 'JPG to PNG converter, free', 'Turn JPG photos into PNG files, and remove a plain background if you need to. Convert many at once. Free, with no upload.',
        'JPG to PNG', 'Save a copy that won’t lose any more detail, or cut out a plain background. Your picture never leaves this device.',
        ['Choose one or more JPG files.', 'To make the background see-through, tick “Remove a plain background”.', 'Download the PNG.'],
        [('Good reasons to convert', 'A website asks for PNG, you want to edit the picture several times, or you need a see-through background. PNG keeps every pixel each time you save.'),
         ('It won’t look sharper', 'Detail lost when the JPG was made can’t come back. The PNG looks the same and the file is usually bigger.'),
         ('Removing the background', 'This works when the background is one colour, like a logo on white. It can’t cut a person out of a holiday photo.')]),
    'webp-to-jpg.html': ('index.html', 'webp-to-jpg', 'WebP to JPG converter, free', 'Turn WebP pictures saved from websites into JPG files that open everywhere. Convert many at once. Free, with no upload.',
        'WebP to JPG', 'Turn a picture saved from a website into one that opens everywhere. Your picture never leaves this device.',
        ['Choose one or more WebP files.', 'Leave the quality at 85%, or change it.', 'Download the JPG, or all of them as a ZIP file.'],
        [('Why you have a WebP file', 'Many websites use WebP because it loads faster. When you save a picture from one of them, you get the same format, and some older programs and upload forms refuse it.'),
         ('If the picture is see-through', 'JPG fills empty areas with a solid colour. Choose PNG on this page instead if you want to keep them see-through.'),
         ('Moving WebP files', 'Only the first frame is saved, so an animated picture becomes a still one.')]),
    'compress-image.html': ('index.html', 'shrink', 'Compress an image to 200 KB or any size, free', 'Make a photo smaller than 50 KB, 100 KB, 200 KB or any limit you type, for forms and email. Free, and never uploaded.',
        'Compress an image', 'Type a limit, such as 200 KB, and get a photo that fits. Your picture never leaves this device.',
        ['Choose one or more photos.', 'Type the largest size you can accept, in KB.', 'Compare it with the original, then download it.'],
        [('How it gets there', 'The quality is lowered first, because that changes the least. If the photo still doesn’t fit, it is made smaller until it does. The result shows its size and quality.'),
         ('Keep more detail', 'Crop out empty space before you compress. The same number of KB then goes to the part that matters.'),
         ('Filling in a form?', 'Type a little less than the limit, such as 190 for 200 KB. <a href="shrink-a-photo.html">See more tips for upload forms</a>.')]),
    'resize-image.html': ('index.html', 'resize', 'Resize an image in pixels, cm, mm or inches, free', 'Change a picture to an exact size in pixels, mm, cm or inches, or pick a ready-made size for prints and social media. Free, no upload.',
        'Resize an image', 'Set an exact size, or pick one for a print or a post. Your picture never leaves this device.',
        ['Choose one or more pictures.', 'Under Size, pick a percentage, a ready-made size, or “Set the exact size”.', 'If the shape is different, choose whether to trim the edges, show the whole picture or stretch it. Then download.'],
        [('Pixels or centimetres?', 'Use pixels for anything seen on a screen. Use mm, cm or inches for something you will print, and pick 300 dpi for a sharp result.'),
         ('Making a picture bigger', 'It can fill more space, but it can’t gain detail, so it will look softer. For a logo, <a href="png-to-svg.html">turn it into an SVG</a> instead.'),
         ('Same picture, new shape', 'A wide photo won’t fit a square without a choice. “Trim the edges” suits photos. “Show the whole picture” suits posters and anything with text near the edge.')]),
}
RELATED = {
    'pdf.html': ['pdf-to-jpg.html', 'jpg-to-pdf.html', 'merge-pdf.html', 'split-pdf.html', 'compress-pdf.html', 'pdf-to-word.html', 'word.html'],
    'index.html': ['png-to-jpg.html', 'jpg-to-png.html', 'webp-to-jpg.html', 'png-to-svg.html', 'svg-to-png.html', 'compress-image.html', 'resize-image.html'],
}
address = lambda f: SITE + ('' if f == 'index.html' else f[:-5])

def swap(pattern, new, text):
    out, n = re.subn(pattern, lambda m: new, text, count=1, flags=re.S)
    assert n == 1, pattern
    return out

def tags(text, file, title, about):
    """Puts the title, description, address and sharing picture into a page"""
    text = re.sub(r'<!-- search -->.*?<!-- /search -->\n', '', text, flags=re.S)
    text = re.sub(r'<meta property="og:[^>]*>\n', '', text)
    if about is None: about = html.unescape(re.search(r'<meta name="description" content="([^"]*)"', text).group(1))
    full, e = f'{title} | {NAME}', lambda s: html.escape(s, quote=True)
    text = swap(r'<title>.*?</title>', f'<title>{e(full)}</title>', text)
    text = swap(r'<meta name="description"[^>]*>\n', f'<meta name="description" content="{e(about)}">\n', text)
    block = f'''<!-- search -->
<link rel="canonical" href="{address(file)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="{NAME}">
<meta property="og:title" content="{e(title)}">
<meta property="og:description" content="{e(about)}">
<meta property="og:url" content="{address(file)}">
<meta property="og:image" content="{SITE}share.png">
<meta name="twitter:card" content="summary_large_image">
'''
    data = None
    if file == 'index.html': data = {'@context': 'https://schema.org', '@type': 'WebSite', 'name': NAME, 'url': SITE}
    elif file in TOOLS or file in ('pdf.html', 'word.html', 'passport.html'):
        data = {'@context': 'https://schema.org', '@type': 'WebApplication', 'name': title.split(',')[0], 'url': address(file), 'description': about, 'applicationCategory': 'MultimediaApplication', 'operatingSystem': 'Any', 'offers': {'@type': 'Offer', 'price': '0', 'priceCurrency': 'CAD'}}
    if data: block += '<script type="application/ld+json">' + json.dumps(data, ensure_ascii=False).replace('<', '\\u003c') + '</script>\n'
    return text.replace('</head>', block + '<!-- /search -->\n</head>', 1)

for file, (title, about) in PAGES.items():
    text = open(file, encoding='utf-8').read()
    open(file, 'w', encoding='utf-8').write(tags(text, file, title, about))

for file, (template, job, title, about, heading, lead, steps, notes) in TOOLS.items():
    text = open(template, encoding='utf-8').read()
    text = swap(r'<!doctype html>\n', f'<!doctype html>\n<!-- Made by make-pages.py from {template}. Change it there -->\n', text)
    text = swap(r'<body>', f'<body data-job="{job}">', text).replace('aria-current="page"', 'aria-current="true"')
    if template == 'pdf.html':
        text = swap(r'(?<=class="pp-title">).*?(?=</h1>)', heading, text)
        text = swap(r'(?<=<span id="job-lead">).*?(?=</span>)', lead, text)
    else:
        text = swap(r'<h1>.*?</h1>\s*<p>.*?</p>', f'<h1>{heading}</h1>\n      <p>{lead}</p>', text)
    names = {f: t[4] for f, t in TOOLS.items()}; names['word.html'] = 'Word to PDF'
    guide = f'''<section id="guide">
    <h2>How to do it</h2>
    <ol class="steps">{''.join(f'<li>{s}</li>' for s in steps)}</ol>
    <h2>Good to know</h2>
    <div class="notes">
''' + ''.join(f'      <div><h3>{h}</h3><p>{t}</p></div>\n' for h, t in notes) + f'''    </div>
    <h2>Your files stay private</h2>
    <p class="wide">Everything happens in your browser. Nothing is uploaded, there is no account, and no watermark is added. <a href="about.html">Read how it works</a>.</p>
    <h2>Related tools</h2>
    <ul class="related">{''.join(f'<li><a href="{f}">{names[f]}</a></li>' for f in RELATED[template] if f != file)}</ul>
  </section>'''
    text = swap(r'<section id="guide">.*?</section>', guide, text)
    open(file, 'w', encoding='utf-8').write(tags(text, file, title, about))

order = ['index.html', *TOOLS, *[f for f in PAGES if f != 'index.html']]
open('sitemap.xml', 'w').write('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + ''.join(f'  <url><loc>{address(f)}</loc></url>\n' for f in order) + '</urlset>\n')
print(len(TOOLS), 'tool pages,', len(order), 'addresses')
