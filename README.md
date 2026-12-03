# Tools | bylouis.io ⚡

A curated set of carefully made, useful tools.

> **[tools.bylouis.io](https://tools.bylouis.io)**

---

## 🧰 Available Tools

### Image Compressor

Batch compress images entirely in your browser using WebAssembly.

- **No uploads** — all processing is 100% client-side
- **Parallel compression** via Web Workers (uses all CPU cores)
- **Batch processing** — compress as many images as your device can handle
- **Re-compress** — tweak settings and re-process without re-uploading
- **One-click download** — individual files or ZIP archive

| Input Formats | Output Formats |
|----------------|----------------|
| JPEG, PNG, WebP, HEIC/HEIF | JPEG, WebP |

*More tools coming soon.*

---

## 🛠️ Tech Stack

| Layer | Technology |
|-------|------------|
| Framework | Next.js 16 (App Router) |
| UI | React 19, Radix UI, Tailwind CSS 4, shadcn/ui |
| Compression | jSquash (WebP, JPEG, PNG WASM codecs) |
| HEIC Support | heic2any |
| Animations | Motion (Framer Motion) |
| Concurrency | Web Workers (parallel, pool-based) |
| Downloads | Browser Blob API, JSZip |
| Analytics | PostHog and first-party pageview, export, and performance logs |
| Build | Turbopack, esbuild (worker bundling) |

---

## 🚀 Getting Started

### Prerequisites

- Node.js (v18+) and npm

### Development

```bash
git clone https://github.com/leonidlouis/nice-tools.git
cd nice-tools

npm install    # also copies WASM files and builds the worker

npm run dev    # start dev server with Turbopack
```

Open [http://localhost:3000](http://localhost:3000).

### Production Build

```bash
npm run build
npm start
```

---

## 🐳 Docker

```bash
docker build -t tools-bylouis .
docker run -p 3000:3000 tools-bylouis
```

---

## 📜 Scripts

| Script | Description |
|--------|-------------|
| `npm run dev` | Start dev server (Turbopack) |
| `npm run dev:worker` | Watch & rebuild compression worker |
| `npm run dev:all` | Dev server + worker watcher concurrently |
| `npm run build` | Production build |
| `npm run build:worker` | Bundle compression worker |
| `npm start` | Start production server |
| `npm run copy-wasm` | Copy WASM files to `public/` |

---

## 🔒 Privacy

- **Zero uploads** — images and data never leave your browser
- **Works offline** after initial page load
- **Site analytics** report public page paths, event names, and numeric web performance timings to PostHog. The visit ID is kept in browser memory. Do Not Track and Global Privacy Control turn off reporting.
- **First-party analytics** record pageviews, exports, and performance timings as identifier-free JSON lines. On the VPS, filter the container logs for `"source":"site-analytics"`.

---

## 📄 License

MIT © 2026 Louis
