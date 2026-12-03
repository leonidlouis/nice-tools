# Nice Tools feature matrix

**December 3, 2026 · 546 reference routes · 437 planned · 109 deferred**

Companion to the [Nice Tools expansion plan](jellykit-expansion-plan.md). Each row links to one reference tool. The subsection specifies where it belongs in Nice Tools, when it ships, and how to verify the group. Existing implementations are flagged where they are the starting point for a mode.

Jellykit lists some tools in more than one category. This matrix assigns each URL once, by implementation area. When a route specifies a format, mode, or calculation, the corresponding action must be discoverable and functional in that mode for the route to count. Two similar routes can share an engine or a preset when it fulfills both requirements. [Reference sitemap](https://jellykit.site/sitemap.xml).

| Release | Routes added | Cumulative |
| --- | ---: | ---: |
| 1 | 94 | 94 |
| 2 | 105 | 199 |
| 3 | 81 | 280 |
| 4 | 89 | 369 |
| 5 | 68 | 437 |
| Deferred | 109 | |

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

47 planned and 13 deferred. [Jellykit pdf catalog](https://jellykit.site/pdf/).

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

### Specialist PDF operations · Deferred

Revisit Office conversion fidelity, presentation mode, document comparison, print imposition, and advanced restrictions after the core exporter works across browsers.

- [PDF compare](https://jellykit.site/tools/pdf-compare/)
- [Apply Bates numbering to PDF pages](https://jellykit.site/tools/pdf-bates/)
- [PDF color space](https://jellykit.site/tools/pdf-color-space/)
- [DOCX to PDF](https://jellykit.site/tools/docx-to-pdf/)
- [PPTX to PDF](https://jellykit.site/tools/pptx-to-pdf/)
- [PDF to HTML](https://jellykit.site/tools/pdf-to-html/)
- [PDF presentation](https://jellykit.site/tools/pdf-presentation/)
- [Set PDF copying and printing restrictions](https://jellykit.site/tools/pdf-restrict/)
- [PDF booklet](https://jellykit.site/tools/pdf-booklet/)

### Advanced PDF layout and inspection · Deferred

Add object-level inspection and full page imposition once the PDF export engine has representative fixtures.

- [PDF structure](https://jellykit.site/tools/pdf-structure/)
- [PDF fonts](https://jellykit.site/tools/pdf-fonts/)
- [PDF attachments](https://jellykit.site/tools/pdf-attachments/)
- [Impose several PDF pages on a single sheet](https://jellykit.site/tools/pdf-n-up/)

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

52 planned and 23 deferred. [Jellykit developer catalog](https://jellykit.site/developer/).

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

### Execution and lower-priority helpers · Deferred

Revisit sandboxed previews and niche codecs only after demand. Keep network requests outside local-processing workflows.

- [Regex library](https://jellykit.site/tools/regex-library/)
- [Base32 encoder](https://jellykit.site/tools/base32-encoder/)
- [Rot13](https://jellykit.site/tools/rot13/)
- [Morse code](https://jellykit.site/tools/morse-code/)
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
