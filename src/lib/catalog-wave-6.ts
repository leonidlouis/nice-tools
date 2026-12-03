import type { CatalogSection } from "./catalog";

export const WAVE_6_CATALOG = [
    { category: "pdf", engine: "pdf-imposition", entries: [
        ["pdf-n-up", "PDF N-up", "Print 2, 4, 6, or 9 PDF pages on each side of a sheet."],
        ["pdf-booklet", "PDF booklet", "Reorder PDF pages into foldable, two-sided booklet sheets."],
    ] },
    { category: "media", engine: "clip", entries: [
        ["video-speed", "Video speed", "Speed up or slow down a clip while preserving audio pitch."],
        ["normalize-audio", "Normalize audio", "Target a consistent loudness in LUFS with true-peak limiting."],
    ] },
    { category: "images", engine: "release-pack", entries: [
        ["release-pack", "Release Pack", "Create app listing, website, and social assets from screenshots and an optional demo clip.", ""],
    ] },
] as const satisfies readonly CatalogSection[];
