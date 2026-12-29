// Single public catalog: home, sidebar, sitemap, command search and /[slug]
// all read from here. Slugs for Wave 1 actions match the feature matrix rows.

import { WAVE_2_CATALOG } from "./catalog-wave-2";
import { WAVE_3_CATALOG } from "./catalog-wave-3";
import { WAVE_4_CATALOG } from "./catalog-wave-4";
import { WAVE_5_CATALOG } from "./catalog-wave-5";
import { WAVE_6_CATALOG } from "./catalog-wave-6";
import { WAVE_8_CATALOG } from "./catalog-wave-8";

export const CATEGORIES = [
    { id: "images", label: "Images" },
    { id: "design", label: "Design & SVG" },
    { id: "pdf", label: "PDF" },
    { id: "files", label: "Files" },
    { id: "data", label: "Data" },
    { id: "developer", label: "Developer" },
    { id: "text", label: "Text" },
    { id: "security", label: "Security" },
    { id: "media", label: "Video & Audio" },
    { id: "business", label: "Business" },
    { id: "social", label: "Social" },
    { id: "utilities", label: "Utilities" },
] as const;

export type CategoryId = (typeof CATEGORIES)[number]["id"];

/**
 * - route: an existing page under src/app/(app)/<slug>
 * - action: generic text/file workspace backed by src/lib/tool-actions.ts
 * - image: image/SVG workspace in src/components/image
 * - recipe: saved batch recipe page
 */
export type ToolEngine = "route" | "action" | "image" | "recipe" | "csv" | "markdown" |
    "image-composition" | "image-sharing" | "pdf-editor" | "pdf-conversion" | "pdf-redaction" | "encryption" | "files" | "codes" | "media" |
    "business-document" | "photo" | "icon" | "screenshot" | "social-image" | "design" | "clip" | "pdf-layout" | "quick-image" |
    "pdf-imposition" | "release-pack" | "pdf-preflight" | "subtitles";

export type CatalogSection = {
    category: CategoryId;
    engine: ToolEngine;
    entries: readonly (readonly [slug: string, title: string, description: string, covers?: string, keywords?: string])[];
};

export type Tool = {
    slug: string;
    title: string;
    description: string;
    category: CategoryId;
    engine: ToolEngine;
    href: string;
    keywords: readonly string[];
    /** Feature-matrix rows this entry fulfils (defaults to its own slug for non-route engines). */
    covers: readonly string[];
};

type Def = {
    slug: string;
    title: string;
    description: string;
    keywords?: string;
    covers?: string;
};

function group(category: CategoryId, engine: ToolEngine, defs: Def[]): Tool[] {
    return defs.map((d) => ({
        slug: d.slug,
        title: d.title,
        description: d.description,
        category,
        engine,
        href:
            engine === "recipe" ? `/recipes/${d.slug}` : `/${d.slug}`,
        keywords: d.keywords ? d.keywords.split(",").map((k) => k.trim()) : [],
        covers: d.covers !== undefined ? d.covers.split(",").map((k) => k.trim()).filter(Boolean) : engine === "route" ? [] : [d.slug],
    }));
}

export const TOOLS: readonly Tool[] = [
    // ---------------------------------------------------------------- Images
    ...group("images", "route", [
        { slug: "image-compressor", title: "Image Compressor", description: "Compress JPEG, PNG, WebP and HEIC in bulk with parallel workers.", keywords: "squash, shrink, heic" },
        { slug: "exif-stripper", title: "EXIF Stripper", description: "Remove location and camera metadata from photos before sharing.", keywords: "metadata, gps, privacy, remove exif" },
    ]),
    ...group("images", "recipe", [
        { slug: "web-images", title: "Prep images for the web", description: "Saved recipe: resize, export WebP and optimize SVGs, then download a ZIP with a manifest.", keywords: "recipe, batch, mixed, zip, workflow, process images", covers: "batch-images" },
    ]),
    ...group("images", "image", [
        { slug: "image-compress", title: "Compress images", description: "Shrink images with a quality slider and see the saved bytes.", keywords: "reduce size, smaller, quality" },
        { slug: "image-convert", title: "Convert images", description: "Convert between PNG, JPEG and WebP with alpha handling.", keywords: "format, change format, export" },
        { slug: "image-resize", title: "Resize images", description: "Resize proportionally by width or height.", keywords: "scale, dimensions, smaller, downscale" },
        { slug: "image-optimizer", title: "Optimize for the web", description: "Web preset: cap at 1920px and export WebP at 80% quality.", keywords: "web, performance, seo, lighthouse" },
        { slug: "batch-resize", title: "Batch resize", description: "Resize many images to one size and download a ZIP.", keywords: "bulk, multiple, many" },
        { slug: "batch-convert", title: "Batch convert", description: "Convert a batch of images to one format.", keywords: "bulk, multiple, many, format" },
        { slug: "batch-compress", title: "Batch compress", description: "Compress many images at once and download a ZIP.", keywords: "bulk, multiple, many, shrink" },
        { slug: "jpg-to-png", title: "JPEG to PNG", description: "Convert JPEG photos to lossless PNG.", keywords: "jpg, jpeg, png, convert" },
        { slug: "png-to-jpg", title: "PNG to JPEG", description: "Convert PNG to JPEG with a chosen background for transparency.", keywords: "png, jpg, jpeg, convert" },
        { slug: "jpg-to-webp", title: "JPEG to WebP", description: "Convert JPEG photos to smaller WebP files.", keywords: "jpg, jpeg, webp, convert" },
        { slug: "png-to-webp", title: "PNG to WebP", description: "Convert PNG to WebP while keeping transparency.", keywords: "png, webp, convert, alpha" },
        { slug: "webp-to-jpg", title: "WebP to JPEG", description: "Convert WebP images to widely supported JPEG.", keywords: "webp, jpg, jpeg, convert" },
        { slug: "webp-to-png", title: "WebP to PNG", description: "Convert WebP to lossless PNG with transparency.", keywords: "webp, png, convert" },
        { slug: "avif-to-jpg", title: "AVIF to JPEG", description: "Convert AVIF images to JPEG (needs a browser that decodes AVIF).", keywords: "avif, jpg, jpeg, convert" },
        { slug: "avif-to-png", title: "AVIF to PNG", description: "Convert AVIF images to PNG (needs a browser that decodes AVIF).", keywords: "avif, png, convert" },
        { slug: "bmp-to-png", title: "BMP to PNG", description: "Convert bitmap files to compact PNG.", keywords: "bmp, bitmap, png, convert" },
        { slug: "gif-to-png", title: "GIF to PNG", description: "Convert the first frame of a GIF to PNG.", keywords: "gif, png, convert" },
        { slug: "image-crop", title: "Crop an image", description: "Crop to exact pixel coordinates or an aspect ratio.", keywords: "cut, trim, aspect ratio" },
        { slug: "image-rotate", title: "Rotate an image", description: "Rotate by 90, 180 or 270 degrees.", keywords: "turn, orientation" },
        { slug: "image-flip", title: "Flip an image", description: "Mirror horizontally or vertically.", keywords: "mirror, reverse" },
        { slug: "image-transform", title: "Combine image transforms", description: "Crop, rotate, flip, resize and convert in one pass.", keywords: "edit, crop, rotate, resize, flip" },
        { slug: "batch-rotate", title: "Batch rotate", description: "Rotate or flip a batch of images at once.", keywords: "bulk, many, rotate" },
        { slug: "batch-crop", title: "Batch crop", description: "Apply the same crop to a batch of images.", keywords: "bulk, many, crop" },
        { slug: "image-viewer", title: "Image viewer", description: "Open images locally and zoom to actual pixels.", keywords: "open, view, preview, zoom" },
        { slug: "image-dimensions", title: "Image dimensions", description: "Read width, height, aspect ratio and size of images.", keywords: "size, resolution, pixels, aspect ratio" },
        { slug: "image-compare", title: "Compare two images", description: "Compare two images side by side at matching zoom.", keywords: "diff, difference, side by side" },
    ]),

    // ---------------------------------------------------------------- Design
    ...group("design", "route", [
        { slug: "svg-optimizer", title: "SVG Optimizer", description: "Minify SVGs with SVGO while keeping visual quality.", keywords: "svgo, minify, compress svg", covers: "svg-optimizer" },
        { slug: "color-palette", title: "Palette generator", description: "Accessibility-first palette generator with contrast checks.", keywords: "colors, scheme, color palette", covers: "palette-generator" },
    ]),
    ...group("design", "action", [
        { slug: "color-tools", title: "Pick and convert colors", description: "Convert between HEX, RGB, HSL and OKLCH.", keywords: "color picker, hex to rgb, hsl, oklch" },
        { slug: "contrast-checker", title: "Contrast checker", description: "Check WCAG contrast between a foreground and background.", keywords: "wcag, accessibility, a11y, contrast ratio" },
    ]),
    ...group("design", "image", [
        { slug: "color-extractor", title: "Color extractor", description: "Click an image to sample exact pixel colors.", keywords: "eyedropper, pick color from image, sample" },
        { slug: "image-palette", title: "Image palette", description: "Generate a representative palette from an image.", keywords: "dominant colors, palette from photo" },
        { slug: "svg-tools", title: "SVG preview", description: "Open an SVG in a sanitized preview and optimize it.", keywords: "svg viewer, safe preview, sanitize" },
        { slug: "svg-to-png", title: "SVG to PNG", description: "Rasterize SVG to PNG at any size with transparency.", keywords: "svg, png, rasterize, export" },
        { slug: "svg-inspector", title: "SVG inspector", description: "Inspect viewBox, size, elements and unsafe content in an SVG.", keywords: "viewbox, analyze svg, elements" },
    ]),

    // ---------------------------------------------------------------- JSON
    ...group("data", "action", [
        { slug: "json-studio", title: "JSON studio", description: "Format, validate and summarize JSON in one place.", keywords: "json editor, pretty" },
        { slug: "json-formatter", title: "JSON formatter", description: "Pretty-print JSON with exact large numbers.", keywords: "beautify, pretty print, indent" },
        { slug: "json-validator", title: "JSON validator", description: "Validate JSON and point to the first error.", keywords: "lint, check, syntax error" },
        { slug: "json-viewer", title: "JSON viewer", description: "Explore JSON as an outline of keys and types.", keywords: "tree, explore, inspect" },
        { slug: "json-schema", title: "JSON schema", description: "Infer a JSON Schema from an example document.", keywords: "schema generator, infer" },
        { slug: "json-diff", title: "JSON diff", description: "Compare two JSON documents by path.", keywords: "compare json, difference" },
        { slug: "json-minifier", title: "JSON minifier", description: "Strip whitespace from JSON.", keywords: "minify, compact, compress json" },
        { slug: "json-sort-keys", title: "JSON sort keys", description: "Sort object keys alphabetically at every level.", keywords: "order keys, alphabetical" },
        { slug: "json-flatten", title: "JSON flatten", description: "Flatten nested JSON into path keys.", keywords: "dot notation, flat" },
        { slug: "json-unflatten", title: "JSON unflatten", description: "Rebuild nested JSON from flattened keys.", keywords: "nest, expand" },
        { slug: "json-escape", title: "JSON escape", description: "Escape text into a JSON string literal.", keywords: "stringify, quote" },
        { slug: "json-unescape", title: "JSON unescape", description: "Turn a JSON string literal back into text.", keywords: "unquote, parse string" },
        { slug: "json-path", title: "JSON path query", description: "Query JSON with a JSONPath expression.", keywords: "jsonpath, query, select, filter" },
        { slug: "json-to-typescript", title: "JSON to TypeScript", description: "Generate TypeScript types from JSON.", keywords: "ts, interface, types" },
    ]),

    // ---------------------------------------------------------------- Developer
    ...group("developer", "route", [
        { slug: "cron-visualizer", title: "Cron schedules", description: "Build and read crontab expressions with upcoming runs.", keywords: "crontab, schedule, cron helper", covers: "cron-helper" },
        { slug: "uuid-generator", title: "UUID generator", description: "Generate v4 and v7 UUIDs in bulk.", keywords: "guid, unique id, v4, v7", covers: "uuid-generator" },
    ]),
    ...group("developer", "action", [
        { slug: "regex-tester", title: "Regex tester", description: "Test a regular expression with groups and replacements.", keywords: "regexp, regular expression, match" },
        { slug: "diff-checker", title: "Diff checker", description: "Compare two text inputs line by line.", keywords: "compare, difference" },
        { slug: "regex-escape", title: "Regex escape", description: "Escape text for use inside a regular expression.", keywords: "regexp, escape special characters" },
        { slug: "regex-splitter", title: "Regex splitter", description: "Split text with a regular expression.", keywords: "split, regexp, separate" },
        { slug: "regex-match-extractor", title: "Regex match extractor", description: "Extract every regex match or group.", keywords: "extract, matches, regexp" },
        { slug: "nanoid-generator", title: "NanoID generator", description: "Generate compact URL-safe NanoIDs.", keywords: "nano id, short id, random id" },
        { slug: "timestamp-converter", title: "Timestamp converter", description: "Convert Unix timestamps, ISO dates and timezones.", keywords: "epoch, iso 8601, timezone, date" },
        { slug: "unix-timestamp", title: "Unix timestamp", description: "Show the current epoch and convert epoch values.", keywords: "epoch, now, seconds, milliseconds" },
    ]),

    // ---------------------------------------------------------------- Text
    ...group("text", "action", [
        { slug: "text-cleaner", title: "Text cleaner", description: "Clean whitespace, invisible characters and line breaks.", keywords: "clean up, normalize" },
        { slug: "text-analyzer", title: "Text analyzer", description: "Words, characters, sentences and reading time at once.", keywords: "statistics, stats, analyze" },
        { slug: "word-counter", title: "Word counter", description: "Count words in text.", keywords: "count words, word count" },
        { slug: "character-counter", title: "Character counter", description: "Count user-visible characters, including emoji.", keywords: "count characters, letters, length" },
        { slug: "reading-time", title: "Reading time", description: "Estimate how long text takes to read.", keywords: "read time, minutes" },
        { slug: "remove-duplicate-lines", title: "Remove duplicate lines", description: "Keep the first copy of each line.", keywords: "dedupe, unique lines" },
        { slug: "sort-lines", title: "Sort lines", description: "Sort lines alphabetically or numerically.", keywords: "order, alphabetical" },
        { slug: "reverse-lines", title: "Reverse lines", description: "Reverse the order of lines.", keywords: "flip order" },
        { slug: "remove-empty-lines", title: "Remove empty lines", description: "Delete blank lines.", keywords: "blank lines" },
        { slug: "text-diff", title: "Text diff", description: "Show inserted and removed lines between two texts.", keywords: "compare, difference" },
        { slug: "find-replace", title: "Find and replace", description: "Replace text with plain or regex matching.", keywords: "search, substitute" },
        { slug: "line-numbers", title: "Line numbers", description: "Add line numbers to text.", keywords: "number lines" },
        { slug: "whitespace-visualizer", title: "Whitespace visualizer", description: "Reveal tabs, spaces and line endings.", keywords: "invisible characters, tabs, crlf" },
        { slug: "duplicate-word-finder", title: "Duplicate word finder", description: "Find repeated words.", keywords: "repeated words" },
        { slug: "repeated-phrase-finder", title: "Repeated phrase finder", description: "Find phrases that repeat.", keywords: "repetition, phrases" },
        { slug: "shuffle-lines", title: "Shuffle lines", description: "Randomize line order.", keywords: "random order" },
        { slug: "trim-whitespace", title: "Trim whitespace", description: "Trim leading and trailing spaces on each line.", keywords: "strip, trim" },
        { slug: "remove-extra-spaces", title: "Remove extra spaces", description: "Collapse repeated spaces.", keywords: "double spaces" },
        { slug: "strip-html-tags", title: "Strip HTML tags", description: "Turn HTML into plain text.", keywords: "remove html, plain text" },
        { slug: "smart-quotes", title: "Smart quotes", description: "Convert straight quotes to typographic quotes.", keywords: "curly quotes, typography" },
        { slug: "sentence-counter", title: "Sentence counter", description: "Count sentences in text.", keywords: "count sentences" },
        { slug: "paragraph-counter", title: "Paragraph counter", description: "Count paragraphs in text.", keywords: "count paragraphs" },
        { slug: "line-counter", title: "Line counter", description: "Count lines in text.", keywords: "count lines" },
    ]),

    // ---------------------------------------------------------------- Security
    ...group("security", "route", [
        { slug: "password-generator", title: "Password generator", description: "Generate high-entropy passwords in your browser.", keywords: "secure password, random password", covers: "password-generator" },
        { slug: "jwt-debugger", title: "JWT Debugger", description: "Decode JSON Web Tokens and read time claims locally.", keywords: "jwt, token, decode" },
    ]),
    ...group("security", "action", [
        { slug: "passphrase-generator", title: "Passphrase generator", description: "Generate memorable multi-word passphrases.", keywords: "diceware, words" },
        { slug: "pin-generator", title: "PIN generator", description: "Generate random numeric PINs.", keywords: "pin code, digits" },
        { slug: "random-string", title: "Random string", description: "Generate random strings from a chosen alphabet.", keywords: "random text, characters" },
        { slug: "secret-generator", title: "Secret generator", description: "Generate API secrets and keys.", keywords: "api key, token, secret key" },
        { slug: "random-hex", title: "Random hex", description: "Generate random hexadecimal bytes.", keywords: "hex bytes" },
        { slug: "random-base64", title: "Random Base64", description: "Generate random Base64 or Base64URL bytes.", keywords: "base64 bytes" },
        { slug: "jwt-decoder", title: "JWT decoder and verifier", description: "Decode a JWT and verify supported signatures locally.", keywords: "jwt verify, signature, hs256, rs256" },
        { slug: "jwt-inspect", title: "JWT claims inspector", description: "Inspect JWT claims and time validity.", keywords: "jwt exp, iat, nbf, claims" },
        { slug: "hash-generator", title: "Hash generator", description: "SHA-1, SHA-256, SHA-384 and SHA-512 digests of text.", keywords: "sha256, digest, checksum" },
        { slug: "file-hash", title: "File checksum", description: "Calculate and compare a file checksum.", keywords: "sha256 file, verify download, checksum" },
    ]),

    // ---------------------------------------------------------------- Video & utilities (existing)
    ...group("media", "route", [
        { slug: "video-converter", title: "Video Converter", description: "Convert videos to MP4, WebM, animated WebP, GIFV or GIF.", keywords: "mp4, webm, gif, convert video", covers: "video-converter" },
    ]),
    ...group("utilities", "route", [
        { slug: "unit-converter", title: "Unit Converter", description: "Convert CSS units and data sizes.", keywords: "px, rem, em, bytes, kb, mb" },
    ]),
    ...[...WAVE_2_CATALOG, ...WAVE_3_CATALOG, ...WAVE_4_CATALOG, ...WAVE_5_CATALOG, ...WAVE_6_CATALOG].flatMap(({ category, engine, entries }) =>
        group(category, engine, entries.map(([slug, title, description, covers, keywords]) => ({ slug, title, description, covers, keywords }))),
    ),
    ...group("pdf", "pdf-preflight", [
        { slug: "pdf-preflight", title: "Print Preflight", description: "Check PDF trim size, bleed boxes, font embedding, and output intents before printing.", keywords: "pdf, print readiness, bleed, trim, fonts, icc, preflight", covers: "" },
    ]),
    ...group("media", "subtitles", [
        { slug: "subtitle-editor", title: "Subtitle Editor", description: "Edit and shift SRT or WebVTT captions and preview them over a local video.", keywords: "subtitles, captions, srt, vtt, webvtt, timing, offset, convert", covers: "" },
    ]),
    ...WAVE_8_CATALOG.flatMap(({ category, engine, entries }) =>
        group(category, engine, entries.map(([slug, title, description, covers = "", keywords]) => ({ slug, title, description, covers, keywords }))),
    ),
];

export function getTool(slug: string): Tool | undefined {
    return TOOLS.find((t) => t.slug === slug);
}

export function toolsByCategory(): { id: CategoryId; label: string; tools: Tool[] }[] {
    return CATEGORIES.map((c) => ({ ...c, tools: TOOLS.filter((t) => t.category === c.id) })).filter(
        (c) => c.tools.length > 0,
    );
}

/** Tools used to live under /tools/. Saved pins, offline copies and open tabs may still use that form. */
export function currentPath(path: string) {
    return path.replace(/^\/tools(?=\/)/, "");
}

/** Unique public URLs (an href appears once even if several entries share it). */
export function publicHrefs(): string[] {
    return [...new Set(TOOLS.map((t) => t.href))];
}
