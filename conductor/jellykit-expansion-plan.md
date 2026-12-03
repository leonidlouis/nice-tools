# Nice Tools expansion plan

**Proposal for tools.bylouis.io · December 3, 2026**

Build the equivalent of **437 of Jellykit's 546 public tool routes (80.0%)**. Make the original 20% of delivery effort about finishing a job in one visit. Start with an image batch you can rerun next week, then expand into verified sharing, screenshot kits, and demo clips.

The [feature-by-feature matrix](jellykit-feature-matrix.md) assigns every reference route a delivery wave or a reason to defer it. A reference route earns coverage when a user can complete its job in Nice Tools. For example, JPEG-to-WebP can open the image converter with those formats preselected. It can share the same editor and engine as PNG-to-WebP.

## What the 80/20 split measures

- **437 selected, 109 deferred.** The 12 Jellykit tool catalogs have 694 listings that resolve to 546 distinct tool URLs. The sitemap contains those same 546 tool URLs. The Career page is a sponsored referral. Search, settings, favorites, and recents are core product features covered separately below. [Jellykit dashboard](https://jellykit.site/), [sitemap](https://jellykit.site/sitemap.xml), [Career page](https://jellykit.site/career/).
- **20% of implementation effort is a planning allocation.** Four complete workflows get this time. Their contribution is measured by the job a user can finish. Re-estimate the allocation after the first wave using actual implementation work.
- **Benchmark depth matters.** The inventory comes from the public category listings and sitemap. Selected product pages were cross-checked. Each wave must confirm inputs, output modes, and limitations for its reference tools before implementation. This is a proposed coverage target.

## Product approach

**Build shared workspaces with direct access to common actions.** Use shadcn preset `b5dLKX68Y` throughout Nice Tools. Give each search result a direct entry point into a specific mode. When a user opens a tool from Google or shares a bookmark, it opens ready for that job. Users with a file already in hand can drop it on the home page and pick an applicable action. A recipe carries compatible outputs between operations in the same tab.

A standalone page and editor per entry would maximize landing-page control and make repeated file handling and fixes expensive. A handful of broad editors would reduce route maintenance and make precise tool searches less useful. Shared workspaces with deep links give each action a recognizable entry point and let the team ship one tested engine per file family.

| Entry point | What the user can do | Acceptance |
| --- | --- | --- |
| Home and browse | Search tools, start with a file or paste, or run a recipe. Show pinned tools and task categories. | Typing “make this PDF smaller” surfaces Compress PDF. Dropping a PDF shows compatible actions before reading its contents for processing. |
| Search | Use command search, aliases, keyboard navigation, filters by input type and category, and mobile search. | A keyboard user finds JPEG-to-WebP, opens the preset, and returns to the prior results with focus restored. |
| Tool workspaces | Use a consistent input, preview, settings, and download layout. Put related actions next to the result when they accept that output. | An image can move from resize to compression in the same session. Back and refresh preserve the selected public mode. |
| Library and settings | Pin tools, reopen recently used tools, switch theme, save recipe settings, and clear local data. Saving a project with files is an explicit action. | Favorites and saved settings survive reload. Clear removes their persisted data. Sensitive tools keep pasted values and generated secrets in memory. |
| Offline and support | Show offline readiness after required assets are cached. Publish format limits and a clear explanation of processing and telemetry. | A cold refresh while offline can open a previously prepared tool, process a fixture, and download the result. An uncached tool explains what it still needs. |

## Design foundation for every wave

The preset uses Lyra, a neutral base with teal accents and charts, Manrope typography, and Lucide icons. Use its tokens, component variants, and interaction states for home, search, every existing and new tool, recipes, settings, and the mobile layout. User-selected colors for exported work belong to the project. [Preset reference](https://ui.shadcn.com/create?preset=b5dLKX68Y).

The supplied command creates a clean Next.js reference in a scratch directory when implementation needs one.

```sh
pnpm dlx shadcn@latest init --preset b5dLKX68Y --template next
```

Nice Tools already has [shadcn configuration](../components.json) and an npm lockfile used by [the Docker build](../Dockerfile). Use shadcn's existing-project command in an isolated implementation checkout. Review its dependency, token, font, and component changes before integrating. [shadcn apply documentation](https://ui.shadcn.com/docs/cli#apply).

```sh
npx shadcn@latest apply --preset b5dLKX68Y
```

- Keep theme tokens in [globals.css](../src/app/globals.css), primitives in `src/components/ui`, and site layout in the existing app shell. Compose those primitives for tool headers, file inputs, previews, empty and error states, and downloads. Extract a shared component when a second caller needs the same behavior.
- Reuse the existing drop zones, preview components, and download controls where they fit. Keep file processing in the current libraries and workers, and keep tool-specific settings near their routes. Replace local theme overrides with preset tokens as each affected screen migrates.
- Finish the Wave 1 design increment by checking home, search, and the existing tools in light and dark modes on desktop and mobile. Verify keyboard focus, the mobile sidebar, and local image import and download after the component update. Run `npm run lint` and `npm run build` locally.

## Use the ten existing routes

All ten routes exist in the checkout and returned HTTP 200 on tools.bylouis.io. Five appear in the current home HTML. SVG Optimizer, EXIF Stripper, Color Palette, Unit Converter, and JWT Debugger exist as direct routes with their home and sidebar links commented out. Treat them as reuse candidates and run their fixture checks before putting them back in navigation. [Live Tools home](https://tools.bylouis.io/), [home source](<../src/app/(app)/page.tsx>), [sidebar source](../src/components/app-sidebar.tsx), [sitemap source](../src/app/sitemap.ts).

| Current route | Plan and acceptance |
| --- | --- |
| [Image Compressor](<../src/app/(app)/image-compressor/page.tsx>) | Reuse the worker pool, previews, and batch download. Add resize and converter modes with verified output signatures, alpha handling, and compatible HEIC input. |
| [Video Converter](<../src/app/(app)/video-converter/page.tsx>) | Reuse the worker, WebCodecs, and FFmpeg paths. Test local MP4 export before adding it alongside the current WebM, GIF, GIFV, and animated WebP options. Keep format and input limits visible. |
| [SVG Optimizer](<../src/app/(app)/svg-optimizer/page.tsx>) | Reuse the SVGO worker. Route optimization, inspection, and raster export through a safe preview. Compare dimensions and appearance on reference fixtures. |
| [EXIF Stripper](<../src/app/(app)/exif-stripper/page.tsx>) | Reuse the JPEG, PNG, and WebP processing paths. The JPEG path can return the original bytes after a stripping error, so reparse the exported bytes before reporting success. Check that the exported image keeps the intended orientation. [JPEG stripping path](../src/workers/exif-stripper.worker.ts#L136). |
| [Color Palette](<../src/app/(app)/color-palette/page.tsx>) | Reuse the palette and contrast logic. Add arbitrary foreground/background comparison, picker modes, and design-token exports. |
| [Unit Converter](<../src/app/(app)/unit-converter/page.tsx>) | Start with the existing CSS and data-size modes. Add unit families such as temperature, length, weight, and volume. Check offsets, rounding, and decimal versus binary units. |
| [JWT Debugger](<../src/app/(app)/jwt-debugger/page.tsx>) | Reuse local decoding and time-claim display. Add local verification against user-provided keys for supported algorithms with separate displayed outcomes for decoding, signature validity, and time claims. |
| [Cron Visualizer](<../src/app/(app)/cron-visualizer/page.tsx>) | Reuse parser, builder, and occurrence preview. Test timezone changes and daylight-saving boundaries. |
| [Password Generator](<../src/app/(app)/password-generator/page.tsx>) | Reuse the generator UI for password, passphrase, and PIN modes. Verify length, character settings, and cryptographic randomness at the source. |
| [UUID Generator](<../src/app/(app)/uuid-generator/page.tsx>) | Reuse bulk v4 and v7 generation and export. Test version bits, counts, and v7 timestamp order. |

**Privacy issue found during planning.** Existing EXIF, SVG, image, and video handlers pass filenames into the analytics wrapper, and page-view tracking includes the query string. Release 1 should allowlist analytics fields and verify actual request bodies with synthetic names and inputs. Product claims about local processing should cover file bytes, filenames, pasted text, secrets, and results. Analytics behavior should have its own clear description. [Analytics wrapper](../src/lib/analytics.ts#L42), [EXIF download event](<../src/app/(app)/exif-stripper/page.tsx#L93>), [SVG file event](<../src/app/(app)/svg-optimizer/page.tsx#L72>), [image preview event](<../src/app/(app)/image-compressor/page.tsx#L131>), [video preview event](<../src/app/(app)/video-converter/page.tsx#L199>), [page-view tracking](../src/components/posthog-pageview.tsx).

## Feature coverage by work area

Counts below assign each reference route to its primary implementation area in Nice Tools. A tool can appear in search and several browse categories.

| Work area | Cover | Defer | Planned capability |
| --- | ---: | ---: | --- |
| Images | 64 | 15 | Batch conversion, compression and resizing, transforms, comparisons, photo edits, screenshot framing, and asset exports. |
| PDF | 47 | 13 | View, merge, split, organize, edit, sign, stamp, compress, rasterize, redact, and work with supported password-protected files. |
| Data | 39 | 0 | JSON and CSV workspaces, schema and diff, charts, table cleanup, format conversion, statistics, and synthetic data. |
| Developer | 52 | 23 | Regex, cron, encoding, URL tools, code formatting, timestamps, IDs, SQL snippets, and reference helpers. |
| Text | 51 | 9 | Clean, count, compare, extract, and transform text. Edit, preview, and convert Markdown. |
| Design | 35 | 4 | Color and contrast, SVG, typography, layout units, gradients, backgrounds, and accessibility previews. |
| Files | 11 | 0 | Inspect, compare, rename, deduplicate, and manage ZIPs. File hashing and encryption also appear under security. |
| Utilities | 58 | 15 | Units, dates, timezones, QR codes, barcodes, arithmetic, household costs, and common financial formulas. |
| Business | 20 | 5 | Invoices, quotes, receipts, purchase orders, and sales and campaign calculations. |
| Social | 17 | 0 | Named image sizes and safe areas, open graph images, and caption preparation. |
| Security | 22 | 5 | Passwords, checksums, JWT inspection, EXIF, redaction, and local encryption. |
| Media | 21 | 20 | Convert, compress, resize, and trim media. Extract frames, make animations, and edit common audio settings. |
| **Total** | **437** | **109** | **80.0% of the public tool routes.** |

## Original workflows

Jellykit already combines resize, conversion, and compression in a batch tool. It also supports saved local projects, metadata removal, individual screenshot framing, social export sizes, and frame extraction. The proposed additions combine those jobs in ways I did not find in the reviewed public catalog. [Batch Image Processor](https://jellykit.site/tools/batch-images/), [Privacy Center](https://jellykit.site/privacy/), [Remove Metadata](https://jellykit.site/tools/remove-metadata/), [Screenshot Studio](https://jellykit.site/tools/screenshot-studio/), [Social Image Maker](https://jellykit.site/tools/social-image-maker/), [Video Frame Extractor](https://jellykit.site/tools/video-frames/).

| Workflow | Experience | Acceptance |
| --- | --- | --- |
| **Batch recipes** · 7% | Save and rerun a named workflow. Start with **Prep images for the web**. Resize and compress raster images, optimize SVGs, and download a ZIP with per-file results. Add optional metadata cleanup with Share Check in Wave 3. | Save, reload, and run on a fresh mixed batch. Each input has an output or error, duplicate names get distinct paths, and recipe export contains settings only. When a recipe requests metadata cleanup, apply the Share Check verification rule. |
| **Share Check** · 5% | Review what a photo batch reveals, pick what to remove, and verify the bytes that will be shared. Expand to supported PDF redaction when the PDF engine can verify its outputs. Export a local report with categories and verdicts. | Tagged JPEG, PNG, and WebP files and an already clean file produce distinct outcomes. A corrupt or unsupported input stays out of the verified ZIP. The report omits raw sensitive tag values. A redacted PDF passes an independent reopen, text extraction, and attachment check before it gets a verified verdict. |
| **Release Screenshot Kit** · 5% | Style an ordered screenshot set once. Export reuse-ready versions for chosen targets such as an app listing, a site, and a social post. Save the style and ordering for the next release. | Two screenshots and three target sizes produce six correctly sized images with stable names. Replace one source and re-export with ordering, styles, and editable captions preserved. |
| **Demo Clip Pack** · 3% | Drop a short clip, choose a range and poster frame, and export a WebM, animated WebP, and poster with matching names. | A short fixture yields three decodable assets. The poster matches the selected frame within one source frame. If one encoder is unavailable or fails, keep the successful exports available and identify the missing variant. |

## Release waves and finish lines

| Wave | Coverage added | Cumulative | Deliverable and exit check |
| --- | ---: | ---: | --- |
| **1. Find and run the essentials** | 94 | 94 | Apply the shadcn preset to the existing app and use one catalog for navigation and search. Ship core image actions, SVG and color, text cleanup, JSON, cron, IDs, and security starters. Deliver the first batch recipe. A user can find JPEG-to-WebP by keyboard, run a mixed batch, and repeat the saved recipe after reload. Run the telemetry request-body check before publishing. |
| **2. Text, tables, and everyday tools** | 105 | 199 | Add CSV cleanup and charts, Markdown, code formatters, encodings, everyday units and dates. A CSV with a quoted newline and formula-like cell survives import and a safe spreadsheet export. A preview of untrusted markup makes zero external resource requests. |
| **3. Documents and verified sharing** | 81 | 280 | Deliver the PDF workspace, ZIP and file tools, QR and barcodes, initial media conversion coverage, and Share Check. Export a reordered, stamped, redacted PDF that reopens correctly and passes verification. Independently decode the QR fixture and reopen a completed ZIP. |
| **4. Creator and publishing workflows** | 89 | 369 | Add photo effects, screenshot frames, design previews, social sizes, invoice documents, and clip editing. Ship Release Screenshot Kit and Demo Clip Pack. Verify actual export sizes, playable outputs, and PDF totals and pagination. |
| **5. Fill coverage gaps** | 68 | 437 | Complete the remaining approved calculators, data helpers, developer references, and PDF layout modes. Run the whole matrix audit and verify each advertised mode through its normal entry point. |

Split each wave by working features. In Wave 1, apply and verify the preset first, then ship the catalog and existing-route checks, then image modes and a batch recipe, and then the remaining first-wave workspaces. Each increment ends with a usable site. Use local verification and one self-review before asking Louis to approve integration.

**Proposed final finish line.** On tools.bylouis.io, 437 benchmarked jobs are discoverable and verified, the original four workflows pass their acceptance checks, and a smoke test on the deployed site exercises real file inputs. Keep the 109 deferred entries in the matrix with reasons. Approve the target and Wave 1 finish line before building.

## Implementation constraints and verification

- **Catalog and routes.** Move the duplicated home, sidebar, and sitemap lists to one registry of public tool IDs, labels, input types, and entry modes. Reuse the current Next.js app shell. Keep current URLs valid. Give alias pages canonical metadata where they represent the same job. Validate links, unique IDs, and search discovery against the matrix.
- **Browser engines.** Extend current workers, Canvas, Web Crypto, and ZIP handling where they fit. Evaluate a PDF renderer and a PDF writer against representative fixtures before committing to them for the full PDF work. Lazy-load PDF, media, and image WASM by tool. Keep batch cancellation, partial success, and per-file errors visible. Confirm the exported media with browser capability checks and real decoder playback. [WebCodecs API](https://developer.mozilla.org/en-US/docs/Web/API/WebCodecs_API).
- **Privacy and storage.** Keep user input and outputs local. Cache application assets for prepared offline tools. Store preferences and recipe settings in browser storage. Save source files only on an explicit project save, and put quota failures and removal in the UI. Keep sensitive fields, raw errors, filenames, and URL queries outside network events. Verify offline behavior on a fresh reload after the tool has been prepared. [Service worker caching](https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API/Using_Service_Workers).
- **Output contracts.** Verify file signatures, content, dimensions, counts, and readability with fixtures. PDF compression can preserve text or offer an explicit rasterized mode. Verify redaction against the exported bytes. Mark password-protected or unsupported inputs explicitly. Reuse one image fixture set, one mixed PDF set, and one mixed CSV set across related modes.
- **Test scope.** Run lint and production build locally for each implementation wave. Test representative flows on desktop Chromium, Firefox, and WebKit or Safari, and smoke-test iOS Safari for file handling. Where an operation relies on a codec or browser API, check that the fallback or unavailable state is accurate. Include keyboard access, mobile file selection, offline reload, and no sensitive bytes in outgoing requests.
