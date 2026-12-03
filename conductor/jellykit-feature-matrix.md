# Nice Tools feature matrix

**December 3, 2026 · 546 reference routes · 442 mapped to waves · 104 deferred**

Companion to the [Nice Tools expansion plan](jellykit-expansion-plan.md). Each row links to one reference tool. The subsection specifies where it belongs in Nice Tools, when it ships, and how to verify the group. Existing implementations are flagged where they are the starting point for a mode.

Jellykit lists some tools in more than one category. This matrix assigns each URL once, by implementation area. When a route specifies a format, mode, or calculation, the corresponding action must be discoverable and functional in that mode for the route to count. Two similar routes can share an engine or a preset when it fulfills both requirements. [Reference sitemap](https://jellykit.site/sitemap.xml).

| Release | Routes added | Cumulative |
| --- | ---: | ---: |
| 1 | 94 | 94 |
| 2 | 105 | 199 |
| 3 | 81 | 280 |
| 4 | 89 | 369 |
| 5 | 68 | 437 |
| 6 | 4 | 441 |
| 8 | 1 | 442 |
| Deferred | 104 | |

Wave 6 also adds Release Pack, an original workflow for packaging app listing, website, and social assets in one ZIP.

## Images

64 planned and 15 deferred. [Jellykit images catalog](https://jellykit.site/images/).

### Compress, convert and resize · Wave 1

Reuse the image workers. Show output size and dimensions, preserve alpha where the target supports it, and offer single files or a ZIP.

- [Compress images](https://jellykit.site/tools/image-compress/). Reuse Image Compressor.
- [Convert images](https://jellykit.site/tools/image-convert/)
- [Resize images](https://jellykit.site/tools/image-resize/)
- [Optimize an image for the web](https://jellykit.site/tools/image-optimizer/). Extend Image Compressor with a web preset.
- [Process an image batch](https://jellykit.site/tools/batch-images/)
- [Batch resize](https://jellykit.site/tools/batch-resize/)
- [Batch convert](https://jellykit.site/tools/batch-convert/)
- [Batch compress](https://jellykit.site/tools/batch-compress/). Reuse Image Compressor batch mode.
- [Convert JPEG to PNG](https://jellykit.site/tools/jpg-to-png/)
- [Convert PNG to JPEG](https://jellykit.site/tools/png-to-jpg/)
- [Convert JPEG to WebP](https://jellykit.site/tools/jpg-to-webp/)
- [PNG to WebP](https://jellykit.site/tools/png-to-webp/)
- [Convert WebP to JPEG](https://jellykit.site/tools/webp-to-jpg/)
- [WebP to PNG](https://jellykit.site/tools/webp-to-png/)
- [Convert AVIF to JPEG](https://jellykit.site/tools/avif-to-jpg/)
- [AVIF to PNG](https://jellykit.site/tools/avif-to-png/)
- [BMP to PNG](https://jellykit.site/tools/bmp-to-png/)
- [GIF to PNG](https://jellykit.site/tools/gif-to-png/)

### Crop and transform · Wave 1

Show crop geometry and orientation before export. Apply rotation, flip and crop to a batch where requested.

- [Crop an image](https://jellykit.site/tools/image-crop/)
- [Rotate an image](https://jellykit.site/tools/image-rotate/)
- [Combine image transforms](https://jellykit.site/tools/image-transform/)
- [Flip an image](https://jellykit.site/tools/image-flip/)
- [Batch rotate](https://jellykit.site/tools/batch-rotate/)
- [Batch crop](https://jellykit.site/tools/batch-crop/)

### Image inspection · Wave 1

Open image files locally. Report actual dimensions and compare two images side by side at matching zoom.

- [Image viewer](https://jellykit.site/tools/image-viewer/)
- [Image dimensions](https://jellykit.site/tools/image-dimensions/)
- [Compare two images](https://jellykit.site/tools/image-compare/)

### Image composition · Wave 3

Preview the layout. Export cropped regions, collages, contact sheets and watermarked images with their chosen dimensions.

- [Image split](https://jellykit.site/tools/image-split/)
- [Image combine](https://jellykit.site/tools/image-combine/)
- [Contact sheet](https://jellykit.site/tools/contact-sheet/)
- [Image watermark](https://jellykit.site/tools/image-watermark/)
- [Image border](https://jellykit.site/tools/image-border/)
- [Rounded corners](https://jellykit.site/tools/rounded-corners/)
- [Circle crop](https://jellykit.site/tools/circle-crop/)

### Photo editor and filters · Wave 4

Edit the image with undo and a before-and-after preview. Export a flattened copy at the chosen quality.

- [Photo editor](https://jellykit.site/tools/photo-editor/)
- [Image filters](https://jellykit.site/tools/image-filters/)
- [Grayscale image](https://jellykit.site/tools/grayscale-image/)
- [Sepia filter](https://jellykit.site/tools/sepia-filter/)
- [Invert image](https://jellykit.site/tools/invert-image/)
- [Duotone generator](https://jellykit.site/tools/duotone-generator/)
- [Threshold image](https://jellykit.site/tools/threshold-image/)
- [Vignette effect](https://jellykit.site/tools/vignette-effect/)
- [Film grain](https://jellykit.site/tools/film-grain/)
- [Blur image](https://jellykit.site/tools/blur-image/)
- [Sharpen image](https://jellykit.site/tools/sharpen-image/)
- [Gamma correction](https://jellykit.site/tools/gamma-correction/)
- [Hue shift](https://jellykit.site/tools/hue-shift/)

### Screenshots and frames · Wave 4

Frame or stitch screenshots with controllable padding and export the indicated size. Check that wrapped annotations stay inside the export.

- [Screenshot studio](https://jellykit.site/tools/screenshot-studio/)
- [Screenshot stitch vertical](https://jellykit.site/tools/screenshot-stitch-vertical/)
- [Screenshot stitch horizontal](https://jellykit.site/tools/screenshot-stitch-horizontal/)
- [Browser mockup](https://jellykit.site/tools/browser-mockup/)
- [macOS window frame](https://jellykit.site/tools/macos-window-frame/)
- [Windows window frame](https://jellykit.site/tools/windows-window-frame/)
- [Phone mockup](https://jellykit.site/tools/phone-mockup/)
- [Laptop mockup](https://jellykit.site/tools/laptop-mockup/)

### Image asset exports · Wave 4

Export a browser favicon set, an ICO or app icon sizes. Show padding and transparency in the preview and verify ZIP dimensions.

- [Favicon generator](https://jellykit.site/tools/favicon-generator/)
- [Generate a favicon from text](https://jellykit.site/tools/text-favicon/)
- [Image to ICO](https://jellykit.site/tools/image-to-ico/)
- [App icon generator](https://jellykit.site/tools/app-icon-generator/)

### Quick image utilities · Wave 5

Generate captions, placeholders and sprite sheets or convert an image into text. Make transparency previews available for background cleanup and signature extraction.

- [Remove white background](https://jellykit.site/tools/remove-white-background/)
- [Add text to image](https://jellykit.site/tools/add-text-to-image/)
- [Sprite sheet generator](https://jellykit.site/tools/sprite-sheet-generator/)
- [Placeholder image](https://jellykit.site/tools/placeholder-image/)
- [Image to Base64](https://jellykit.site/tools/image-to-base64/)

### Additional image effects · Deferred

Revisit specialist effects separately once the editor is in use.

- [Browse and apply a broader image effects suite](https://jellykit.site/tools/image-effects/)
- [Posterize image](https://jellykit.site/tools/posterize-image/)
- [Emboss image](https://jellykit.site/tools/emboss-image/)
- [Edge detection](https://jellykit.site/tools/edge-detection/)
- [Photo to sketch](https://jellykit.site/tools/photo-to-sketch/)
- [Halftone generator](https://jellykit.site/tools/halftone-generator/)
- [Pixelate an image as an art effect](https://jellykit.site/tools/pixel-art-maker/)
- [Colorize image](https://jellykit.site/tools/colorize-image/)
- [Solarize image](https://jellykit.site/tools/solarize-image/)

### Specialist image utilities · Deferred

Revisit specialty image effects and background cleanup after a browser capability spike.

- [Remove background](https://jellykit.site/tools/remove-background/)
- [Green screen remover](https://jellykit.site/tools/green-screen-remover/)
- [Signature extractor](https://jellykit.site/tools/signature-extractor/)
- [Image to ASCII](https://jellykit.site/tools/image-to-ascii/)
- [Meme generator](https://jellykit.site/tools/meme-generator/)
- [Add caption](https://jellykit.site/tools/add-caption/)

## PDF

49 planned and 11 deferred. [Jellykit pdf catalog](https://jellykit.site/pdf/).

### Read and organize PDFs · Wave 3

Open a thumbnail and search view. Test page counts, order and rotations with mixed page sizes and guarded ranges.

- [Organize, annotate, sign, and watermark PDFs in one session](https://jellykit.site/tools/pdf-studio/)
- [Edit pages, add overlays, and fill supported PDF forms](https://jellykit.site/tools/pdf-editor/)
- [PDF viewer](https://jellykit.site/tools/pdf-viewer/)
- [Merge PDFs](https://jellykit.site/tools/pdf-merge/)
- [Split a PDF](https://jellykit.site/tools/pdf-split/)
- [Export selected PDF pages](https://jellykit.site/tools/pdf-extract/)
- [PDF delete pages](https://jellykit.site/tools/pdf-delete-pages/)
- [Reorder PDF pages](https://jellykit.site/tools/pdf-reorder/)
- [PDF rotate](https://jellykit.site/tools/pdf-rotate/)
- [PDF duplicate](https://jellykit.site/tools/pdf-duplicate/)
- [PDF reverse](https://jellykit.site/tools/pdf-reverse/)
- [Manage PDF pages in a thumbnail grid](https://jellykit.site/tools/pdf-organizer/)
- [PDF delete blank](https://jellykit.site/tools/pdf-delete-blank/)
- [PDF extract odd even](https://jellykit.site/tools/pdf-extract-odd-even/)
- [PDF interleave](https://jellykit.site/tools/pdf-interleave/)

### Write on PDFs · Wave 3

Apply annotations, a drawn or imported signature, page numbers or a watermark. Reopen the result in another reader and verify placement across rotated pages.

- [Add PDF highlights, notes, and shapes](https://jellykit.site/tools/pdf-annotate/)
- [Add a drawn or imported signature to a PDF](https://jellykit.site/tools/pdf-sign/)
- [PDF watermark](https://jellykit.site/tools/pdf-watermark/)
- [PDF page numbers](https://jellykit.site/tools/pdf-page-numbers/)
- [PDF header footer](https://jellykit.site/tools/pdf-header-footer/)
- [PDF add date](https://jellykit.site/tools/pdf-add-date/)
- [PDF flatten](https://jellykit.site/tools/pdf-flatten/)

### Compress, rasterize and extract · Wave 3

Preview output size. Render selected pages at the requested DPI, keep their order and extract available text. Mark scans with no text layer.

- [PDF compress](https://jellykit.site/tools/pdf-compress/)
- [Assemble images into one PDF](https://jellykit.site/tools/images-to-pdf/)
- [Rasterize PDF pages at the selected resolution](https://jellykit.site/tools/pdf-to-images/)
- [Extract text from a PDF with a text layer](https://jellykit.site/tools/pdf-to-text/)
- [Extract embedded images from a PDF](https://jellykit.site/tools/pdf-images/)
- [PDF screenshot](https://jellykit.site/tools/pdf-screenshot/)
- [Text to PDF](https://jellykit.site/tools/text-to-pdf/)
- [Markdown to PDF](https://jellykit.site/tools/markdown-to-pdf/)
- [PDF word counter](https://jellykit.site/tools/pdf-word-counter/)
- [PDF to WebP](https://jellykit.site/tools/pdf-to-webp/)
- [Render PDF pages as JPEGs](https://jellykit.site/tools/pdf-to-jpg/)
- [PDF to PNG](https://jellykit.site/tools/pdf-to-png/)

### PDF privacy · Wave 3

Inspect and clear supported metadata, protect or unlock files with the supplied password, and verify permanent redactions against exported text and embedded content.

- [PDF remove metadata](https://jellykit.site/tools/pdf-remove-metadata/)
- [Permanently remove selected PDF content](https://jellykit.site/tools/pdf-redact/)
- [Add a PDF open password](https://jellykit.site/tools/pdf-protect/)
- [Remove protection using the supplied PDF password](https://jellykit.site/tools/pdf-unlock/)
- [PDF change password](https://jellykit.site/tools/pdf-change-password/)

### PDF inspection and page layout · Wave 5

Inspect size, version, fonts, attachments and page dimensions. Preview page crops, resizing, margins and imposed layouts before export.

- [PDF inspector](https://jellykit.site/tools/pdf-inspector/)
- [PDF size analyzer](https://jellykit.site/tools/pdf-size-analyzer/)
- [PDF page counter](https://jellykit.site/tools/pdf-page-counter/)
- [PDF page dimensions](https://jellykit.site/tools/pdf-page-dimensions/)
- [PDF version](https://jellykit.site/tools/pdf-version/)
- [PDF crop](https://jellykit.site/tools/pdf-crop/)
- [PDF resize](https://jellykit.site/tools/pdf-resize/)
- [PDF margins](https://jellykit.site/tools/pdf-margins/)

### Print layout · Wave 6

Check the sheet-side order before export. Verify that the exported sheets are sized correctly and keep the source page rotation, crop, and vector text.

- [PDF booklet](https://jellykit.site/tools/pdf-booklet/)
- [Impose several PDF pages on a single sheet](https://jellykit.site/tools/pdf-n-up/)

### Specialist PDF operations · Deferred

Revisit Office conversion fidelity, presentation mode, document comparison, and advanced restrictions after the core exporter works across browsers.

- [PDF compare](https://jellykit.site/tools/pdf-compare/)
- [Apply Bates numbering to PDF pages](https://jellykit.site/tools/pdf-bates/)
- [PDF color space](https://jellykit.site/tools/pdf-color-space/)
- [DOCX to PDF](https://jellykit.site/tools/docx-to-pdf/)
- [PPTX to PDF](https://jellykit.site/tools/pptx-to-pdf/)
- [PDF to HTML](https://jellykit.site/tools/pdf-to-html/)
- [PDF presentation](https://jellykit.site/tools/pdf-presentation/)
- [Set PDF copying and printing restrictions](https://jellykit.site/tools/pdf-restrict/)

### Advanced PDF layout and inspection · Deferred

Add dedicated object-level inspection entry points once there is demand beyond the PDF inspector.

- [PDF structure](https://jellykit.site/tools/pdf-structure/)
- [PDF fonts](https://jellykit.site/tools/pdf-fonts/)
- [PDF attachments](https://jellykit.site/tools/pdf-attachments/)

## Data

39 planned and 0 deferred. [Jellykit data catalog](https://jellykit.site/data/).

### JSON workspace · Wave 1

Format, validate and inspect JSON against fixtures for nesting, malformed input and schema errors. Preserve large numbers or report where exactness is unavailable.

- [JSON studio](https://jellykit.site/tools/json-studio/)
- [JSON formatter](https://jellykit.site/tools/json-formatter/)
- [JSON validator](https://jellykit.site/tools/json-validator/)
- [JSON viewer](https://jellykit.site/tools/json-viewer/)
- [JSON schema](https://jellykit.site/tools/json-schema/)
- [JSON diff](https://jellykit.site/tools/json-diff/)
- [JSON minifier](https://jellykit.site/tools/json-minifier/)
- [JSON sort keys](https://jellykit.site/tools/json-sort-keys/)
- [JSON flatten](https://jellykit.site/tools/json-flatten/)
- [JSON unflatten](https://jellykit.site/tools/json-unflatten/)
- [JSON escape](https://jellykit.site/tools/json-escape/)
- [JSON unescape](https://jellykit.site/tools/json-unescape/)
- [Query JSON using a path](https://jellykit.site/tools/json-path/)
- [JSON to typescript](https://jellykit.site/tools/json-to-typescript/)

### CSV workspace · Wave 2

Profile, clean, sort and chart CSV. Preview changes and verify headers, delimiters, quoted multiline cells and a safe spreadsheet export.

- [CSV studio](https://jellykit.site/tools/csv-studio/)
- [CSV analyzer](https://jellykit.site/tools/csv-analyzer/)
- [CSV cleaner](https://jellykit.site/tools/csv-cleaner/)
- [CSV chart](https://jellykit.site/tools/csv-chart/)
- [Find duplicate CSV rows](https://jellykit.site/tools/csv-duplicates/)
- [Find missing CSV values](https://jellykit.site/tools/csv-missing/)
- [CSV split column](https://jellykit.site/tools/csv-split-column/)
- [CSV merge columns](https://jellykit.site/tools/csv-merge-columns/)
- [CSV sort filter](https://jellykit.site/tools/csv-sort-filter/)
- [TSV to CSV](https://jellykit.site/tools/tsv-to-csv/)
- [CSV to TSV](https://jellykit.site/tools/csv-to-tsv/)
- [CSV delimiter converter](https://jellykit.site/tools/csv-delimiter-converter/)
- [CSV validator](https://jellykit.site/tools/csv-validator/)
- [CSV formatter](https://jellykit.site/tools/csv-formatter/)

### Data conversion · Wave 2

Preview output rows and schema. Report loss of nested structure or unsupported values before exporting JSON, CSV, YAML or SQL.

- [CSV to JSON](https://jellykit.site/tools/csv-to-json/)
- [JSON to CSV](https://jellykit.site/tools/json-to-csv/)
- [Convert YAML and JSON](https://jellykit.site/tools/yaml-json/)
- [CSV to SQL](https://jellykit.site/tools/csv-to-sql/)
- [JSON to SQL](https://jellykit.site/tools/json-to-sql/)

### Sample data and statistics · Wave 5

Generate synthetic rows with a repeatable seed. Check summary statistics against known datasets and show the selected convention.

- [Mock data generator](https://jellykit.site/tools/mock-data-generator/)
- [Mock JSON](https://jellykit.site/tools/mock-json/)
- [Mock CSV](https://jellykit.site/tools/mock-csv/)
- [Statistics calculator](https://jellykit.site/tools/statistics-calculator/)
- [Standard deviation](https://jellykit.site/tools/standard-deviation/)
- [Percentile calculator](https://jellykit.site/tools/percentile-calculator/)

## Developer

53 planned and 22 deferred. [Jellykit developer catalog](https://jellykit.site/developer/).

### Regex, diffs and schedules · Wave 1

Show regex groups and replacements, isolate expensive expressions, and compare text. Show cron occurrences for the selected timezone with DST fixtures.

- [Regex tester](https://jellykit.site/tools/regex-tester/)
- [Compare two text inputs](https://jellykit.site/tools/diff-checker/)
- [Regex escape](https://jellykit.site/tools/regex-escape/)
- [Regex splitter](https://jellykit.site/tools/regex-splitter/)
- [Regex match extractor](https://jellykit.site/tools/regex-match-extractor/)
- [Build and read cron schedules](https://jellykit.site/tools/cron-helper/). Reuse Cron Visualizer.

### IDs and timestamps · Wave 1

Preserve v4 and v7 ID options and verify timestamp round trips across timezones.

- [Generate UUID v4 and v7](https://jellykit.site/tools/uuid-generator/). Reuse UUID Generator.
- [Generate NanoIDs](https://jellykit.site/tools/nanoid-generator/)
- [Convert Unix timestamps, ISO dates, and timezones](https://jellykit.site/tools/timestamp-converter/)
- [Show and convert epoch timestamps](https://jellykit.site/tools/unix-timestamp/)

### Encodings and URLs · Wave 2

Round-trip common character, byte and URL encodings. Use fixtures for Unicode, malformed escapes, tracking parameters and repeated query keys.

- [Encode as Base64](https://jellykit.site/tools/base64/)
- [Base64 decode](https://jellykit.site/tools/base64-decode/)
- [URL encoder](https://jellykit.site/tools/url-encoder/)
- [URL decoder](https://jellykit.site/tools/url-decoder/)
- [Encode HTML entities](https://jellykit.site/tools/html-entities/)
- [Decode HTML entities](https://jellykit.site/tools/html-decode/)
- [HEX encoder](https://jellykit.site/tools/hex-encoder/)
- [HEX decoder](https://jellykit.site/tools/hex-decoder/)
- [Binary converter](https://jellykit.site/tools/binary-converter/)
- [ASCII converter](https://jellykit.site/tools/ascii-converter/)
- [Octal converter](https://jellykit.site/tools/octal-converter/)
- [Unicode converter](https://jellykit.site/tools/unicode-converter/)
- [Code point converter](https://jellykit.site/tools/code-point-converter/)
- [Unicode inspector](https://jellykit.site/tools/unicode-inspector/)
- [URL parser](https://jellykit.site/tools/url-parser/)
- [Remove tracking parameters from a URL](https://jellykit.site/tools/url-cleaner/)
- [Remove campaign tags from a URL](https://jellykit.site/tools/utm-cleaner/)
- [Query string builder](https://jellykit.site/tools/query-string-builder/)
- [Query string parser](https://jellykit.site/tools/query-string-parser/)
- [Add campaign tags to a URL](https://jellykit.site/tools/utm-builder/)

### Code formatters · Wave 2

Report parse errors with positions and preserve semantics through formatting where supported.

- [SQL formatter](https://jellykit.site/tools/sql-formatter/)
- [SQL minifier](https://jellykit.site/tools/sql-minifier/)
- [YAML formatter](https://jellykit.site/tools/yaml-formatter/)
- [XML formatter](https://jellykit.site/tools/xml-formatter/)
- [XML validator](https://jellykit.site/tools/xml-validator/)
- [HTML formatter](https://jellykit.site/tools/html-formatter/)
- [HTML minifier](https://jellykit.site/tools/html-minifier/)
- [CSS formatter](https://jellykit.site/tools/css-formatter/)
- [CSS minifier](https://jellykit.site/tools/css-minifier/)

### Reference and code helpers · Wave 5

Expose copyable snippets and source-linked tables. Parse version rules, permissions, GitHub URLs and network ranges against known examples.

- [HTTP status](https://jellykit.site/tools/http-status/)
- [MIME lookup](https://jellykit.site/tools/mime-lookup/)
- [Browser info](https://jellykit.site/tools/browser-info/)
- [Gitignore generator](https://jellykit.site/tools/gitignore-generator/)
- [Conventional commit](https://jellykit.site/tools/conventional-commit/)
- [Git branch name](https://jellykit.site/tools/git-branch-name/)
- [Semver calculator](https://jellykit.site/tools/semver-calculator/)
- [Semver parser](https://jellykit.site/tools/semver-parser/)
- [SQL insert generator](https://jellykit.site/tools/sql-insert-generator/)
- [SQL in clause](https://jellykit.site/tools/sql-in-clause/)
- [Subnet calculator](https://jellykit.site/tools/subnet-calculator/)
- [IP converter](https://jellykit.site/tools/ip-converter/)
- [Calculate Unix permissions](https://jellykit.site/tools/chmod-calculator/)

### Morse code · Wave 8

Translate text to International Morse and back.

- [Morse code](https://jellykit.site/tools/morse-code/)

### Execution and lower-priority helpers · Deferred

Revisit sandboxed previews and niche codecs only after demand. Keep network requests outside local-processing workflows.

- [Regex library](https://jellykit.site/tools/regex-library/)
- [Base32 encoder](https://jellykit.site/tools/base32-encoder/)
- [Rot13](https://jellykit.site/tools/rot13/)
- [HTTP client](https://jellykit.site/tools/http-client/)
- [Curl converter](https://jellykit.site/tools/curl-converter/)
- [Curl generator](https://jellykit.site/tools/curl-generator/)
- [Fetch generator](https://jellykit.site/tools/fetch-generator/)
- [Axios generator](https://jellykit.site/tools/axios-generator/)
- [Httpie generator](https://jellykit.site/tools/httpie-generator/)
- [Git commands](https://jellykit.site/tools/git-commands/)
- [HTML playground](https://jellykit.site/tools/html-playground/)
- [CSS playground](https://jellykit.site/tools/css-playground/)
- [Javascript playground](https://jellykit.site/tools/javascript-playground/)
- [HTML to PDF](https://jellykit.site/tools/html-to-pdf/)

### Extra browser and network references · Deferred

Revisit overlapping browser diagnostics, reference tables and specialist network conversions after the first developer release.

- [User agent](https://jellykit.site/tools/user-agent/)
- [Keyboard tester](https://jellykit.site/tools/keyboard-tester/)
- [HTTP headers reference](https://jellykit.site/tools/http-headers-reference/)
- [ASCII table](https://jellykit.site/tools/ascii-table/)
- [GitHub URL parser](https://jellykit.site/tools/github-url-parser/)
- [CIDR splitter](https://jellykit.site/tools/cidr-splitter/)
- [IP range to CIDR](https://jellykit.site/tools/ip-range-to-cidr/)
- [IPv6 calculator](https://jellykit.site/tools/ipv6-calculator/)

## Text

51 planned and 9 deferred. [Jellykit text catalog](https://jellykit.site/text/).

### Clean, measure and edit text · Wave 1

Show the changed text and relevant counts. Preserve intentional line breaks and handle Unicode and CRLF input.

- [Text cleaner](https://jellykit.site/tools/text-cleaner/)
- [Text analyzer](https://jellykit.site/tools/text-analyzer/)
- [Word counter](https://jellykit.site/tools/word-counter/)
- [Character counter](https://jellykit.site/tools/character-counter/)
- [Reading time](https://jellykit.site/tools/reading-time/)
- [Remove duplicate lines](https://jellykit.site/tools/remove-duplicate-lines/)
- [Sort lines](https://jellykit.site/tools/sort-lines/)
- [Reverse lines](https://jellykit.site/tools/reverse-lines/)
- [Remove empty lines](https://jellykit.site/tools/remove-empty-lines/)
- [Text diff](https://jellykit.site/tools/text-diff/)
- [Find replace](https://jellykit.site/tools/find-replace/)
- [Line numbers](https://jellykit.site/tools/line-numbers/)
- [Whitespace visualizer](https://jellykit.site/tools/whitespace-visualizer/)
- [Duplicate word finder](https://jellykit.site/tools/duplicate-word-finder/)
- [Repeated phrase finder](https://jellykit.site/tools/repeated-phrase-finder/)
- [Shuffle lines](https://jellykit.site/tools/shuffle-lines/)
- [Trim whitespace](https://jellykit.site/tools/trim-whitespace/)
- [Remove extra spaces](https://jellykit.site/tools/remove-extra-spaces/)
- [Strip HTML tags](https://jellykit.site/tools/strip-html-tags/)
- [Smart quotes](https://jellykit.site/tools/smart-quotes/)
- [Sentence counter](https://jellykit.site/tools/sentence-counter/)
- [Paragraph counter](https://jellykit.site/tools/paragraph-counter/)
- [Line counter](https://jellykit.site/tools/line-counter/)

### Markdown editing · Wave 2

Support editing, preview, outline, link extraction and HTML conversion. Disable active content and remote resources in previews by default.

- [Markdown editor](https://jellykit.site/tools/markdown-editor/)
- [Markdown preview](https://jellykit.site/tools/markdown-preview/)
- [Markdown to HTML](https://jellykit.site/tools/markdown-to-html/)
- [HTML to markdown](https://jellykit.site/tools/html-to-markdown/)
- [Markdown toc](https://jellykit.site/tools/markdown-toc/)
- [Markdown link extractor](https://jellykit.site/tools/markdown-link-extractor/)
- [Markdown formatter](https://jellykit.site/tools/markdown-formatter/)
- [Markdown diff](https://jellykit.site/tools/markdown-diff/)

### Case and extraction · Wave 2

Provide formats and extractors as named modes. Check accented letters, emoji, empty matches and duplicate handling.

- [Extract urls](https://jellykit.site/tools/extract-urls/)
- [Extract emails](https://jellykit.site/tools/extract-emails/)
- [Extract hashtags](https://jellykit.site/tools/extract-hashtags/)
- [Extract mentions](https://jellykit.site/tools/extract-mentions/)
- [Switch between text case styles](https://jellykit.site/tools/case-converter/)
- [Camel case](https://jellykit.site/tools/camel-case/)
- [Pascal case](https://jellykit.site/tools/pascal-case/)
- [Snake case](https://jellykit.site/tools/snake-case/)
- [Kebab case](https://jellykit.site/tools/kebab-case/)
- [Slug generator](https://jellykit.site/tools/slug-generator/)
- [Lorem ipsum](https://jellykit.site/tools/lorem-ipsum/)
- [Extract numbers](https://jellykit.site/tools/extract-numbers/)
- [Extract phone numbers](https://jellykit.site/tools/extract-phone-numbers/)
- [Constant case](https://jellykit.site/tools/constant-case/)
- [Dot case](https://jellykit.site/tools/dot-case/)
- [Path case](https://jellykit.site/tools/path-case/)
- [Lowercase](https://jellykit.site/tools/lowercase/)
- [Uppercase](https://jellykit.site/tools/uppercase/)
- [Title case](https://jellykit.site/tools/title-case/)
- [Sentence case](https://jellykit.site/tools/sentence-case/)

### Decorative Unicode styles · Deferred

Revisit if there is demand for stylized pasted text and its screen-reader trade-offs.

- [Fancy text generator](https://jellykit.site/tools/fancy-text-generator/)
- [Bold text generator](https://jellykit.site/tools/bold-text-generator/)
- [Italic text generator](https://jellykit.site/tools/italic-text-generator/)
- [Cursive text generator](https://jellykit.site/tools/cursive-text-generator/)
- [Strikethrough text](https://jellykit.site/tools/strikethrough-text/)
- [Upside down text](https://jellykit.site/tools/upside-down-text/)
- [Small caps text](https://jellykit.site/tools/small-caps-text/)
- [Bubble text](https://jellykit.site/tools/bubble-text/)
- [Fancy to plain text](https://jellykit.site/tools/fancy-to-plain-text/)

## Design

35 planned and 4 deferred. [Jellykit design catalog](https://jellykit.site/design/).

### Color, contrast and SVG · Wave 1

Reuse the color and SVG routes. Verify contrast using known color pairs. Sanitize SVG previews and inspect view boxes and byte differences before export.

- [Pick and convert colors](https://jellykit.site/tools/color-tools/). Extend Color Palette with a picker and color conversions.
- [Palette generator](https://jellykit.site/tools/palette-generator/). Reuse Color Palette.
- [Contrast checker](https://jellykit.site/tools/contrast-checker/). Extend Color Palette with pairwise contrast checks.
- [Sample colors from an image](https://jellykit.site/tools/color-extractor/)
- [Generate a representative palette from an image](https://jellykit.site/tools/image-palette/)
- [Open a sanitized SVG preview](https://jellykit.site/tools/svg-tools/)
- [SVG optimizer](https://jellykit.site/tools/svg-optimizer/). Reuse SVG Optimizer.
- [SVG to PNG](https://jellykit.site/tools/svg-to-png/)
- [SVG inspector](https://jellykit.site/tools/svg-inspector/)

### CSS, typography and layout · Wave 4

Preview typography and box effects across viewport sizes. Copy CSS and export palette or design tokens in supported formats.

- [Gradient generator](https://jellykit.site/tools/gradient-generator/)
- [CSS shadow](https://jellykit.site/tools/css-shadow/)
- [Border radius](https://jellykit.site/tools/border-radius/)
- [Type scale](https://jellykit.site/tools/type-scale/)
- [Font pairing](https://jellykit.site/tools/font-pairing/)
- [Inspect uploaded font details](https://jellykit.site/tools/font-inspector/)
- [Spacing calculator](https://jellykit.site/tools/spacing-calculator/)
- [Text shadow generator](https://jellykit.site/tools/text-shadow-generator/)
- [CSS button generator](https://jellykit.site/tools/css-button-generator/)
- [CSS blob generator](https://jellykit.site/tools/css-blob-generator/)
- [Clamp generator](https://jellykit.site/tools/clamp-generator/)
- [Responsive font calculator](https://jellykit.site/tools/responsive-font-calculator/)
- [Aspect ratio](https://jellykit.site/tools/aspect-ratio/)
- [DPI calculator](https://jellykit.site/tools/dpi-calculator/)
- [Px to rem](https://jellykit.site/tools/px-to-rem/). Promote the Unit Converter type sizing mode.
- [Viewport calculator](https://jellykit.site/tools/viewport-calculator/)
- [Grid calculator](https://jellykit.site/tools/grid-calculator/)
- [Golden ratio](https://jellykit.site/tools/golden-ratio/)

### Graphics and accessibility previews · Wave 4

Export background patterns and syntax-highlighted code cards. Label color-vision previews as simulations and support deterministic image comparisons.

- [Image color blindness](https://jellykit.site/tools/image-color-blindness/)
- [Color blindness simulator](https://jellykit.site/tools/color-blindness-simulator/)
- [Background generator](https://jellykit.site/tools/background-generator/)
- [Mesh gradient generator](https://jellykit.site/tools/mesh-gradient-generator/)
- [Pattern generator](https://jellykit.site/tools/pattern-generator/)
- [Noise texture generator](https://jellykit.site/tools/noise-texture-generator/)
- [CSS pattern generator](https://jellykit.site/tools/css-pattern-generator/)
- [Code to image](https://jellykit.site/tools/code-to-image/)

### Extra CSS presets · Deferred

Revisit ready-made styling presets and extra noise controls after the standard CSS generators and background tools.

- [Glassmorphism generator](https://jellykit.site/tools/glassmorphism-generator/)
- [Neumorphism generator](https://jellykit.site/tools/neumorphism-generator/)
- [Neo brutalism generator](https://jellykit.site/tools/neo-brutalism-generator/)
- [CSS noise generator](https://jellykit.site/tools/css-noise-generator/)

## Files

11 planned and 0 deferred. [Jellykit files catalog](https://jellykit.site/files/).

### Archive and file management · Wave 3

Inspect files and ZIP entries, extract selected files, compare contents and show batch rename collisions before producing a ZIP.

- [File inspector](https://jellykit.site/tools/file-inspector/)
- [Extract selected files from a ZIP archive](https://jellykit.site/tools/zip-tool/)
- [Bundle files into a ZIP archive](https://jellykit.site/tools/zip-create/)
- [File type detector](https://jellykit.site/tools/file-type-detector/)
- [File size analyzer](https://jellykit.site/tools/file-size-analyzer/)
- [Batch rename](https://jellykit.site/tools/batch-rename/)
- [Duplicate files](https://jellykit.site/tools/duplicate-files/)
- [File compare](https://jellykit.site/tools/file-compare/)
- [Folder inspector](https://jellykit.site/tools/folder-inspector/)
- [Inspect contents of a ZIP archive](https://jellykit.site/tools/zip-browser/)
- [HEX viewer](https://jellykit.site/tools/hex-viewer/)

## Utilities

58 planned and 15 deferred. [Jellykit utilities catalog](https://jellykit.site/utilities/).

### Units and everyday arithmetic · Wave 2

Share one converter across unit presets. Verify metric and imperial, decimal and binary bytes, rounding and divide-by-zero behavior.

- [Unit converter](https://jellykit.site/tools/unit-converter/). Extend Unit Converter with additional unit families.
- [Length converter](https://jellykit.site/tools/length-converter/)
- [Weight converter](https://jellykit.site/tools/weight-converter/)
- [Temperature converter](https://jellykit.site/tools/temperature-converter/)
- [Speed converter](https://jellykit.site/tools/speed-converter/)
- [Area converter](https://jellykit.site/tools/area-converter/)
- [Volume converter](https://jellykit.site/tools/volume-converter/)
- [Bytes converter](https://jellykit.site/tools/bytes-converter/). Extend Unit Converter for decimal and binary bytes.
- [Percentage calculator](https://jellykit.site/tools/percentage-calculator/)
- [Percentage change](https://jellykit.site/tools/percentage-change/)
- [Ratio calculator](https://jellykit.site/tools/ratio-calculator/)
- [Discount calculator](https://jellykit.site/tools/discount-calculator/)
- [Tip calculator](https://jellykit.site/tools/tip-calculator/)
- [Time calculator](https://jellykit.site/tools/time-calculator/)
- [Resolution calculator](https://jellykit.site/tools/resolution-calculator/)
- [Unit price](https://jellykit.site/tools/unit-price/)
- [Split bill](https://jellykit.site/tools/split-bill/)
- [Proportion calculator](https://jellykit.site/tools/proportion-calculator/)
- [Number base converter](https://jellykit.site/tools/number-base-converter/)

### Dates and timezones · Wave 2

Use explicit locale, timezone and date boundaries. Cover leap days, ambiguous DST hours and a stated business-day or holiday convention.

- [Date difference](https://jellykit.site/tools/date-difference/)
- [Timezone converter](https://jellykit.site/tools/timezone-converter/)
- [World clock](https://jellykit.site/tools/world-clock/)
- [Week number](https://jellykit.site/tools/week-number/)
- [ISO 8601 formatter](https://jellykit.site/tools/iso-8601-formatter/)
- [Relative time](https://jellykit.site/tools/relative-time/)
- [Duration calculator](https://jellykit.site/tools/duration-calculator/)
- [Working days](https://jellykit.site/tools/working-days/)
- [Add days](https://jellykit.site/tools/add-days/)
- [Age calculator](https://jellykit.site/tools/age-calculator/)

### QR codes and barcodes · Wave 3

Create and scan local QR codes and verify decoded output. Validate barcode check digits and keep Wi-Fi credentials out of history.

- [Generate a QR code](https://jellykit.site/tools/qr-generator/)
- [Create a Wi-Fi QR code](https://jellykit.site/tools/wifi-qr/)
- [VCard QR](https://jellykit.site/tools/vcard-qr/)
- [QR scanner](https://jellykit.site/tools/qr-scanner/)
- [Barcode generator](https://jellykit.site/tools/barcode-generator/)
- [EAN barcode](https://jellykit.site/tools/ean-barcode/)
- [UPC barcode](https://jellykit.site/tools/upc-barcode/)

### Math, finance and household costs · Wave 5

Give each calculator validated input, stated formula and output units. Check zero rates, rounding and missing values against reference examples.

- [Compound interest](https://jellykit.site/tools/compound-interest/)
- [CAGR calculator](https://jellykit.site/tools/cagr-calculator/)
- [Loan calculator](https://jellykit.site/tools/loan-calculator/)
- [EMI calculator](https://jellykit.site/tools/emi-calculator/)
- [Scientific calculator](https://jellykit.site/tools/scientific-calculator/)
- [Simple interest](https://jellykit.site/tools/simple-interest/)
- [SIP calculator](https://jellykit.site/tools/sip-calculator/)
- [Inflation calculator](https://jellykit.site/tools/inflation-calculator/)
- [Savings goal](https://jellykit.site/tools/savings-goal/)
- [Rule of 72](https://jellykit.site/tools/rule-of-72/)
- [Average calculator](https://jellykit.site/tools/average-calculator/)
- [Weighted average](https://jellykit.site/tools/weighted-average/)
- [Gcd lcm](https://jellykit.site/tools/gcd-lcm/)
- [Exponent calculator](https://jellykit.site/tools/exponent-calculator/)
- [Logarithm calculator](https://jellykit.site/tools/logarithm-calculator/)
- [Modulo calculator](https://jellykit.site/tools/modulo-calculator/)
- [Quadratic solver](https://jellykit.site/tools/quadratic-solver/)
- [Fraction calculator](https://jellykit.site/tools/fraction-calculator/)
- [Mortgage calculator](https://jellykit.site/tools/mortgage-calculator/)
- [Fuel cost calculator](https://jellykit.site/tools/fuel-cost-calculator/)
- [Electricity cost calculator](https://jellykit.site/tools/electricity-cost-calculator/)
- [Pace calculator](https://jellykit.site/tools/pace-calculator/)

### Niche calculators, randomizers and timers · Deferred

Revisit timer reliability across sleeping tabs and niche arithmetic after the converter. Health tools need a dedicated accuracy pass.

- [Prime checker](https://jellykit.site/tools/prime-checker/)
- [Factorial calculator](https://jellykit.site/tools/factorial-calculator/)
- [Countdown timer](https://jellykit.site/tools/countdown-timer/)
- [Random number](https://jellykit.site/tools/random-number/)
- [Random color](https://jellykit.site/tools/random-color/)
- [Random name](https://jellykit.site/tools/random-name/)
- [Random picker](https://jellykit.site/tools/random-picker/)
- [Dice roller](https://jellykit.site/tools/dice-roller/)
- [Roman numerals](https://jellykit.site/tools/roman-numerals/)
- [Number to words](https://jellykit.site/tools/number-to-words/)
- [Stopwatch](https://jellykit.site/tools/stopwatch/)
- [Timer](https://jellykit.site/tools/timer/)
- [Pomodoro timer](https://jellykit.site/tools/pomodoro-timer/)
- [BMI calculator](https://jellykit.site/tools/bmi-calculator/)
- [Calorie calculator](https://jellykit.site/tools/calorie-calculator/)

## Business

20 planned and 5 deferred. [Jellykit business catalog](https://jellykit.site/business/).

### Business documents · Wave 4

Create line items, tax, discounts, and totals. Export printable PDFs and verify cents, long names and page breaks.

- [Invoice generator](https://jellykit.site/tools/invoice-generator/)
- [Receipt generator](https://jellykit.site/tools/receipt-generator/)
- [Quote generator](https://jellykit.site/tools/quote-generator/)
- [Bill generator](https://jellykit.site/tools/bill-generator/)
- [Invoice hours](https://jellykit.site/tools/invoice-hours/)
- [Purchase order](https://jellykit.site/tools/purchase-order/)

### Business and campaign math · Wave 5

Show currencies or percentages, rounding conventions and inputs. Use fixed scenarios for break-even, rates and campaign costs.

- [VAT calculator](https://jellykit.site/tools/vat-calculator/)
- [Profit margin](https://jellykit.site/tools/profit-margin/)
- [Markup calculator](https://jellykit.site/tools/markup-calculator/)
- [Break even calculator](https://jellykit.site/tools/break-even-calculator/)
- [Revenue calculator](https://jellykit.site/tools/revenue-calculator/)
- [Commission calculator](https://jellykit.site/tools/commission-calculator/)
- [ROI calculator](https://jellykit.site/tools/roi-calculator/)
- [ROAS calculator](https://jellykit.site/tools/roas-calculator/)
- [Conversion rate](https://jellykit.site/tools/conversion-rate/)
- [CTR calculator](https://jellykit.site/tools/ctr-calculator/)
- [CPM calculator](https://jellykit.site/tools/cpm-calculator/)
- [CPC calculator](https://jellykit.site/tools/cpc-calculator/)
- [Freelance rate calculator](https://jellykit.site/tools/freelance-rate-calculator/)
- [Amount in words](https://jellykit.site/tools/amount-in-words/)

### Jurisdiction-specific payroll · Deferred

Revisit salary estimates after choosing jurisdictions and a source for tax assumptions.

- [Salary calculator](https://jellykit.site/tools/salary-calculator/)

### Additional business templates · Deferred

Revisit these workflows after the invoice template and pagination rules are in use.

- [Packing slip](https://jellykit.site/tools/packing-slip/)
- [Proforma invoice](https://jellykit.site/tools/proforma-invoice/)
- [Credit note](https://jellykit.site/tools/credit-note/)
- [Expense report](https://jellykit.site/tools/expense-report/)

## Social

17 planned and 0 deferred. [Jellykit social catalog](https://jellykit.site/social/).

### Publishing formats and caption prep · Wave 4

Render share images at exact sizes with platform-aware safe areas. Preview copy counts and line breaks with representative captions.

- [Social image maker](https://jellykit.site/tools/social-image-maker/)
- [Social character counter](https://jellykit.site/tools/social-character-counter/)
- [Caption formatter](https://jellykit.site/tools/caption-formatter/)
- [Resize an image to a selected platform preset](https://jellykit.site/tools/social-image-resizer/)
- [Instagram post image](https://jellykit.site/tools/instagram-post-image/)
- [Instagram story image](https://jellykit.site/tools/instagram-story-image/)
- [X post image](https://jellykit.site/tools/x-post-image/)
- [X header image](https://jellykit.site/tools/x-header-image/)
- [Linkedin post image](https://jellykit.site/tools/linkedin-post-image/)
- [Linkedin banner image](https://jellykit.site/tools/linkedin-banner-image/)
- [Youtube thumbnail image](https://jellykit.site/tools/youtube-thumbnail-image/)
- [Youtube banner image](https://jellykit.site/tools/youtube-banner-image/)
- [Compose an Open Graph share image](https://jellykit.site/tools/og-image-maker/)
- [Profile picture maker](https://jellykit.site/tools/profile-picture-maker/)
- [Line break formatter](https://jellykit.site/tools/line-break-formatter/)
- [Hashtag formatter](https://jellykit.site/tools/hashtag-formatter/)
- [Thread splitter](https://jellykit.site/tools/thread-splitter/)

## Security

22 planned and 5 deferred. [Jellykit security catalog](https://jellykit.site/security/).

### Passwords, tokens and checksums · Wave 1

Generate passwords and random bytes locally. Show decoded versus cryptographically verified JWT state, and check digests against standard test vectors.

- [Password generator](https://jellykit.site/tools/password-generator/). Reuse Password Generator.
- [Passphrase generator](https://jellykit.site/tools/passphrase-generator/). Extend Password Generator with a passphrase mode.
- [Random string](https://jellykit.site/tools/random-string/)
- [Secret generator](https://jellykit.site/tools/secret-generator/)
- [Decode the JWT and verify supported signatures locally](https://jellykit.site/tools/jwt-decoder/). Extend JWT Debugger with signature verification.
- [Inspect JWT claims and time validity](https://jellykit.site/tools/jwt-inspect/). Reuse JWT Debugger claims view.
- [Random HEX](https://jellykit.site/tools/random-hex/)
- [Random Base64](https://jellykit.site/tools/random-base64/)
- [Pin generator](https://jellykit.site/tools/pin-generator/). Extend Password Generator with a PIN mode.
- [Hash generator](https://jellykit.site/tools/hash-generator/)
- [Calculate and compare file checksums](https://jellykit.site/tools/file-hash/)

### Metadata, redaction and local encryption · Wave 3

Show the fields found, apply edits or encryption locally, and verify the output before making a safe-export claim.

- [Inspect image metadata and format](https://jellykit.site/tools/image-metadata/). Extend EXIF Stripper with an inspection mode.
- [Remove supported image metadata](https://jellykit.site/tools/remove-metadata/). Extend EXIF Stripper.
- [EXIF viewer](https://jellykit.site/tools/exif-viewer/). Extend EXIF Stripper with an inspection mode.
- [Strip EXIF tags using the EXIF preset](https://jellykit.site/tools/exif-remover/). Extend EXIF Stripper.
- [Mask selected regions of an image](https://jellykit.site/tools/image-redact/)
- [Image pixelate](https://jellykit.site/tools/image-pixelate/)
- [Text redactor](https://jellykit.site/tools/text-redactor/)
- [Encrypt file](https://jellykit.site/tools/encrypt-file/)
- [Decrypt file](https://jellykit.site/tools/decrypt-file/)
- [Encrypt text](https://jellykit.site/tools/encrypt-text/)
- [Decrypt text](https://jellykit.site/tools/decrypt-text/)

### Credential production tools · Deferred

Revisit real key enrollment, proprietary token creation and persistent authenticator secrets separately from read-only token inspection.

- [JWT generator](https://jellykit.site/tools/jwt-generator/)
- [TOTP generator](https://jellykit.site/tools/totp-generator/)
- [Key pair generator](https://jellykit.site/tools/key-pair-generator/)
- [SSH key generator](https://jellykit.site/tools/ssh-key-generator/)
- [RSA key generator](https://jellykit.site/tools/rsa-key-generator/)

## Media

23 planned and 18 deferred. [Jellykit media catalog](https://jellykit.site/media/).

### Inspect and convert clips · Wave 3

Show source metadata, codec capabilities and output settings. Verify supported formats with playable sample exports and report unsupported encoders before work begins.

- [Convert video to available WebM or MP4 formats](https://jellykit.site/tools/video-converter/). Extend Video Converter with browser-tested MP4 support.
- [Video inspector](https://jellykit.site/tools/video-inspector/)
- [Video compress](https://jellykit.site/tools/video-compress/)
- [Video resize](https://jellykit.site/tools/video-resize/)
- [Audio inspector](https://jellykit.site/tools/audio-inspector/)
- [Audio converter](https://jellykit.site/tools/audio-converter/)

### Video, GIF and audio edits · Wave 4

Preview time ranges, exports and frames. Verify output duration, aspect ratio and audio sync on different browser engines.

- [Video frames](https://jellykit.site/tools/video-frames/)
- [Video thumbnails](https://jellykit.site/tools/video-thumbnails/)
- [Video to GIF](https://jellykit.site/tools/video-to-gif/)
- [Extract frames from an animated GIF](https://jellykit.site/tools/gif-frames/)
- [Build a GIF from image frames](https://jellykit.site/tools/gif-maker/)
- [Build a GIF from images in the media workspace](https://jellykit.site/tools/gif-maker-media/)
- [Extract audio](https://jellykit.site/tools/extract-audio/)
- [Video trim](https://jellykit.site/tools/video-trim/)
- [Video crop](https://jellykit.site/tools/video-crop/)
- [Mute video](https://jellykit.site/tools/mute-video/)
- [Video rotate](https://jellykit.site/tools/video-rotate/)
- [Audio waveform](https://jellykit.site/tools/audio-waveform/)
- [Audio trimmer](https://jellykit.site/tools/audio-trimmer/)
- [Audio volume](https://jellykit.site/tools/audio-volume/)
- [Audio fade](https://jellykit.site/tools/audio-fade/)

### Speed and loudness · Wave 6

Verify changed duration and preserved audio pitch on video exports. Measure integrated loudness and true peak on normalized audio.

- [Video speed](https://jellykit.site/tools/video-speed/)
- [Normalize audio](https://jellykit.site/tools/normalize-audio/)

### Recording, analysis and specialty audio · Deferred

Revisit device permissions, recording compatibility, time-stretching and specialty generators after core playback and export are stable.

- [Audio spectrogram](https://jellykit.site/tools/audio-spectrogram/)
- [Screen recorder](https://jellykit.site/tools/screen-recorder/)
- [Webcam recorder](https://jellykit.site/tools/webcam-recorder/)
- [Voice recorder](https://jellykit.site/tools/voice-recorder/)
- [Webcam photo](https://jellykit.site/tools/webcam-photo/)
- [Audio speed](https://jellykit.site/tools/audio-speed/)
- [Audio tempo](https://jellykit.site/tools/audio-tempo/)
- [Audio pitch](https://jellykit.site/tools/audio-pitch/)
- [Reverse audio](https://jellykit.site/tools/reverse-audio/)
- [Remove silence](https://jellykit.site/tools/remove-silence/)
- [Tone generator](https://jellykit.site/tools/tone-generator/)
- [Noise generator](https://jellykit.site/tools/noise-generator/)
- [Frequency sweep](https://jellykit.site/tools/frequency-sweep/)
- [Binaural beats](https://jellykit.site/tools/binaural-beats/)
- [DTMF generator](https://jellykit.site/tools/dtmf-generator/)
- [Metronome](https://jellykit.site/tools/metronome/)

### Advanced clip edits · Deferred

Revisit audio joins and channel processing after cross-browser export and sync are stable.

- [Audio joiner](https://jellykit.site/tools/audio-joiner/)
- [Stereo to mono](https://jellykit.site/tools/stereo-to-mono/)
