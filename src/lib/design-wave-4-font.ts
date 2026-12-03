// Local font file inspection. Reads the sfnt table directory and the metadata
// tables (name, head, hhea, maxp, post, OS/2, cmap, fvar, GSUB/GPOS) straight
// from the bytes: TrueType, OpenType/CFF, collections (first font), WOFF
// (zlib, decompressed locally) and WOFF2 (Brotli, when the runtime can
// decompress it; otherwise the directory only). Nothing leaves the device.

export type FontFormat = "truetype" | "opentype" | "collection" | "woff" | "woff2";

export type FontTable = { tag: string; length: number; compressedLength?: number; transformed?: boolean };
export type FontName = { id: number; label: string; value: string };
export type UnicodeBlock = { name: string; start: number; end: number; covered: number };
export type FontAxis = { tag: string; name: string; min: number; default: number; max: number; hidden: boolean };

export type FontReport = {
    format: FontFormat;
    formatLabel: string;
    outlines: "TrueType (glyf)" | "CFF" | "CFF2" | "Bitmap or unknown" | null;
    /** "full" when every metadata table was read; "directory" for WOFF2 without Brotli. */
    detail: "full" | "directory";
    notes: string[];
    fileSize: number;
    fontCount: number;
    tables: FontTable[];
    names: FontName[];
    family: string;
    subfamily: string;
    fullName: string;
    postScriptName: string;
    version: string;
    unitsPerEm: number | null;
    created: string | null;
    modified: string | null;
    bbox: [number, number, number, number] | null;
    glyphCount: number | null;
    metrics: Record<string, number>;
    weightClass: number | null;
    widthClass: number | null;
    italicAngle: number | null;
    monospace: boolean | null;
    styleFlags: string[];
    embedding: string | null;
    vendor: string | null;
    characters: number;
    ranges: [number, number][];
    blocks: UnicodeBlock[];
    axes: FontAxis[];
    instances: string[];
    features: string[];
    color: string[];
};

export const FONT_LIMIT_BYTES = 40 * 1024 * 1024;

export type Decompress = (data: Uint8Array) => Promise<Uint8Array> | Uint8Array;

const NAME_LABELS: Record<number, string> = {
    0: "Copyright",
    1: "Family",
    2: "Subfamily",
    3: "Unique ID",
    4: "Full name",
    5: "Version",
    6: "PostScript name",
    7: "Trademark",
    8: "Manufacturer",
    9: "Designer",
    10: "Description",
    11: "Vendor URL",
    12: "Designer URL",
    13: "License",
    14: "License URL",
    16: "Typographic family",
    17: "Typographic subfamily",
    18: "Compatible full name",
    19: "Sample text",
    20: "PostScript CID name",
    21: "WWS family",
    22: "WWS subfamily",
    25: "Variations PostScript prefix",
};

const BLOCKS: readonly [string, number, number][] = [
    ["Basic Latin", 0x20, 0x7e],
    ["Latin-1 Supplement", 0xa0, 0xff],
    ["Latin Extended-A", 0x100, 0x17f],
    ["Latin Extended-B", 0x180, 0x24f],
    ["IPA Extensions", 0x250, 0x2af],
    ["Greek and Coptic", 0x370, 0x3ff],
    ["Cyrillic", 0x400, 0x4ff],
    ["Armenian", 0x530, 0x58f],
    ["Hebrew", 0x590, 0x5ff],
    ["Arabic", 0x600, 0x6ff],
    ["Devanagari", 0x900, 0x97f],
    ["Thai", 0xe00, 0xe7f],
    ["Georgian", 0x10a0, 0x10ff],
    ["Latin Extended Additional", 0x1e00, 0x1eff],
    ["Greek Extended", 0x1f00, 0x1fff],
    ["General Punctuation", 0x2000, 0x206f],
    ["Currency Symbols", 0x20a0, 0x20cf],
    ["Letterlike Symbols", 0x2100, 0x214f],
    ["Number Forms", 0x2150, 0x218f],
    ["Arrows", 0x2190, 0x21ff],
    ["Mathematical Operators", 0x2200, 0x22ff],
    ["Box Drawing", 0x2500, 0x257f],
    ["Geometric Shapes", 0x25a0, 0x25ff],
    ["Miscellaneous Symbols", 0x2600, 0x26ff],
    ["Hiragana", 0x3040, 0x309f],
    ["Katakana", 0x30a0, 0x30ff],
    ["CJK Unified Ideographs", 0x4e00, 0x9fff],
    ["Hangul Syllables", 0xac00, 0xd7af],
    ["Private Use Area", 0xe000, 0xf8ff],
    ["Emoji and pictographs", 0x1f300, 0x1faff],
];

// WOFF2 known-table index (spec table 3.1), 63 entries.
const WOFF2_TAGS = (
    "cmap head hhea hmtx maxp name OS/2 post cvt_ fpgm glyf loca prep CFF_ VORG EBDT EBLC gasp hdmx kern LTSH PCLT VDMX vhea vmtx BASE GDEF GPOS GSUB EBSC JSTF MATH CBDT CBLC COLR CPAL SVG_ " +
    "sbix acnt avar bdat bloc bsln cvar fdsc feat fmtx fvar gvar hsty just lcar mort morx opbd prop trak Zapf Silf Glat Gloc Feat Sill"
)
    .split(" ")
    .map((t) => t.replace("_", " "));

class Reader {
    view: DataView;
    constructor(public bytes: Uint8Array) {
        this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    }
    get length() {
        return this.bytes.length;
    }
    check(offset: number, size: number) {
        if (offset < 0 || offset + size > this.bytes.length) throw new Error("The font data is truncated or damaged.");
    }
    u8(o: number) {
        this.check(o, 1);
        return this.view.getUint8(o);
    }
    u16(o: number) {
        this.check(o, 2);
        return this.view.getUint16(o);
    }
    i16(o: number) {
        this.check(o, 2);
        return this.view.getInt16(o);
    }
    u32(o: number) {
        this.check(o, 4);
        return this.view.getUint32(o);
    }
    i32(o: number) {
        this.check(o, 4);
        return this.view.getInt32(o);
    }
    fixed(o: number) {
        return this.i32(o) / 65536;
    }
    tag(o: number) {
        this.check(o, 4);
        return String.fromCharCode(...this.bytes.subarray(o, o + 4));
    }
    slice(o: number, size: number) {
        this.check(o, size);
        return this.bytes.subarray(o, o + size);
    }
}

export function sniffFont(bytes: Uint8Array): FontFormat | null {
    if (bytes.length < 12) return null;
    const tag = String.fromCharCode(...bytes.subarray(0, 4));
    if (tag === "wOFF") return "woff";
    if (tag === "wOF2") return "woff2";
    if (tag === "ttcf") return "collection";
    if (tag === "OTTO") return "opentype";
    if (tag === "true" || (bytes[0] === 0 && bytes[1] === 1 && bytes[2] === 0 && bytes[3] === 0)) return "truetype";
    return null;
}

function unsupported(bytes: Uint8Array) {
    const head = new TextDecoder("latin1").decode(bytes.subarray(0, 64));
    if (bytes.length > 36 && bytes[34] === 0x4c && bytes[35] === 0x50) return "Embedded OpenType (EOT) files are not supported. Convert to WOFF2 or TTF first.";
    if (head.startsWith("%!PS-AdobeFont") || head.startsWith("%!FontType1") || (bytes[0] === 0x80 && bytes[1] === 0x01)) return "PostScript Type 1 fonts are not supported. Use an OpenType (OTF) version.";
    if (/<svg|<font/i.test(head)) return "SVG fonts are not supported.";
    return "This is not a font file. Supported formats: TTF, OTF, TTC/OTC, WOFF and WOFF2.";
}

const FORMAT_LABELS: Record<FontFormat, string> = {
    truetype: "TrueType (.ttf)",
    opentype: "OpenType (.otf)",
    collection: "Font collection (.ttc/.otc)",
    woff: "WOFF 1.0 (.woff)",
    woff2: "WOFF 2.0 (.woff2)",
};

export const FORMAT_SUPPORT: readonly { format: string; support: string }[] = [
    { format: "TTF, OTF", support: "Full table details and live preview" },
    { format: "TTC, OTC collections", support: "Details of the first font and the font count; preview depends on the browser" },
    { format: "WOFF", support: "Full details (zlib tables decompressed on this device) and preview" },
    { format: "WOFF2", support: "Full details (Brotli decompressed on this device) and preview; WOFF2 collections show the table directory only" },
    { format: "EOT, Type 1, SVG fonts", support: "Not supported" },
];

/** Inspect a font file. `brotli` decodes WOFF2 table data; without it WOFF2 shows the directory only. */
export async function inspectFont(input: Uint8Array, options: { brotli?: Decompress | null } = {}): Promise<FontReport> {
    if (input.length > FONT_LIMIT_BYTES) throw new Error(`Fonts up to ${FONT_LIMIT_BYTES / 1024 / 1024} MB can be inspected.`);
    const format = sniffFont(input);
    if (!format) throw new Error(unsupported(input));
    const file = new Reader(input);
    const notes: string[] = [];
    let tables = new Map<string, Uint8Array>();
    let directory: FontTable[] = [];
    let fontCount = 1;
    let detail: FontReport["detail"] = "full";

    if (format === "woff") {
        ({ tables, directory } = await readWoff(file));
    } else if (format === "woff2") {
        const result = await readWoff2(file, options.brotli ?? null);
        tables = result.tables;
        directory = result.directory;
        fontCount = result.fontCount;
        if (!result.decompressed) {
            detail = "directory";
            notes.push("The WOFF2 data could not be decompressed, so only the table directory is shown. The live preview may still work; open the TTF or OTF for full details.");
        }
        if (result.fontCount > 1) notes.push(`WOFF2 collection with ${result.fontCount} fonts: only the table directory is shown.`);
    } else {
        let offset = 0;
        if (format === "collection") {
            fontCount = file.u32(8);
            if (fontCount < 1 || fontCount > 10000) throw new Error("The font collection header is damaged.");
            offset = file.u32(12);
            notes.push(`Collection with ${fontCount} fonts. Details below are for the first font.`);
        }
        ({ tables, directory } = readSfnt(file, offset));
    }

    const report: FontReport = {
        format,
        formatLabel: FORMAT_LABELS[format],
        outlines: outlinesFrom(directory.map((t) => t.tag)),
        detail,
        notes,
        fileSize: input.length,
        fontCount,
        tables: directory,
        names: [],
        family: "",
        subfamily: "",
        fullName: "",
        postScriptName: "",
        version: "",
        unitsPerEm: null,
        created: null,
        modified: null,
        bbox: null,
        glyphCount: null,
        metrics: {},
        weightClass: null,
        widthClass: null,
        italicAngle: null,
        monospace: null,
        styleFlags: [],
        embedding: null,
        vendor: null,
        characters: 0,
        ranges: [],
        blocks: [],
        axes: [],
        instances: [],
        features: [],
        color: directory.map((t) => t.tag).filter((t) => ["COLR", "CPAL", "SVG ", "CBDT", "sbix"].includes(t)).map((t) => t.trim()),
    };
    if (detail === "directory") return report;

    const table = (tag: string) => {
        const data = tables.get(tag);
        return data ? new Reader(data) : null;
    };
    const guard = (tag: string, read: () => void) => {
        try {
            read();
        } catch {
            notes.push(`The ${tag.trim()} table could not be read; it may be damaged.`);
        }
    };

    let names = new Map<number, string>();
    const name = table("name");
    if (name) guard("name", () => (names = readNames(name)));
    report.names = [...names].filter(([id]) => NAME_LABELS[id]).map(([id, value]) => ({ id, label: NAME_LABELS[id], value }));
    const pick = (...ids: number[]) => ids.map((id) => report.names.find((n) => n.id === id)?.value).find(Boolean) ?? "";
    report.family = pick(16, 1);
    report.subfamily = pick(17, 2);
    report.fullName = pick(4);
    report.postScriptName = pick(6);
    report.version = pick(5);

    const head = table("head");
    if (head)
        guard("head", () => {
            if (head.u32(12) !== 0x5f0f3cf5) notes.push("The head table magic number is wrong; the file may be damaged.");
            report.unitsPerEm = head.u16(18);
            report.created = longDateTime(head, 20);
            report.modified = longDateTime(head, 28);
            report.bbox = [head.i16(36), head.i16(38), head.i16(40), head.i16(42)];
        });
    const maxp = table("maxp");
    if (maxp) guard("maxp", () => (report.glyphCount = maxp.u16(4)));
    const hhea = table("hhea");
    if (hhea)
        guard("hhea", () => {
            report.metrics.hheaAscender = hhea.i16(4);
            report.metrics.hheaDescender = hhea.i16(6);
            report.metrics.hheaLineGap = hhea.i16(8);
        });
    const post = table("post");
    if (post)
        guard("post", () => {
            report.italicAngle = post.fixed(4);
            report.metrics.underlinePosition = post.i16(8);
            report.metrics.underlineThickness = post.i16(10);
            report.monospace = post.u32(12) !== 0;
        });
    const os2 = table("OS/2");
    if (os2) guard("OS/2", () => readOs2(os2, report));
    const cmap = table("cmap");
    if (cmap)
        guard("cmap", () => {
            report.ranges = readCmap(cmap);
            report.characters = report.ranges.reduce((n, [a, b]) => n + b - a + 1, 0);
            report.blocks = BLOCKS.map(([blockName, start, end]) => ({ name: blockName, start, end, covered: overlap(report.ranges, start, end) })).filter((b) => b.covered > 0);
        });
    const fvar = table("fvar");
    if (fvar) guard("fvar", () => readFvar(fvar, report, names));
    const features = new Set<string>();
    for (const tag of ["GSUB", "GPOS"]) {
        const t = table(tag);
        if (t) guard(tag, () => readFeatures(t).forEach((f) => features.add(f)));
    }
    report.features = [...features].sort();
    if (!table("kern") && !features.has("kern") && report.outlines !== null) notes.push("No kerning data (kern table or OpenType kern feature) was found.");
    return report;
}

function outlinesFrom(tags: string[]): FontReport["outlines"] {
    if (tags.includes("glyf")) return "TrueType (glyf)";
    if (tags.includes("CFF2")) return "CFF2";
    if (tags.includes("CFF ")) return "CFF";
    return tags.length ? "Bitmap or unknown" : null;
}

function readSfnt(file: Reader, offset: number) {
    const count = file.u16(offset + 4);
    if (count === 0 || count > 512) throw new Error("The font table directory is damaged.");
    const tables = new Map<string, Uint8Array>();
    const directory: FontTable[] = [];
    for (let i = 0; i < count; i++) {
        const record = offset + 12 + i * 16;
        const tag = file.tag(record);
        const start = file.u32(record + 8);
        const length = file.u32(record + 12);
        if (start + length > file.length) throw new Error(`The ${tag.trim()} table runs past the end of the file; it may be truncated.`);
        tables.set(tag, file.slice(start, length));
        directory.push({ tag, length });
    }
    return { tables, directory };
}

async function inflate(data: Uint8Array) {
    const stream = new Blob([data as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream("deflate"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function readWoff(file: Reader) {
    const count = file.u16(12);
    if (count === 0 || count > 512) throw new Error("The WOFF table directory is damaged.");
    const tables = new Map<string, Uint8Array>();
    const directory: FontTable[] = [];
    for (let i = 0; i < count; i++) {
        const record = 44 + i * 20;
        const tag = file.tag(record);
        const offset = file.u32(record + 4);
        const compLength = file.u32(record + 8);
        const origLength = file.u32(record + 12);
        const raw = file.slice(offset, compLength);
        let data = raw;
        if (compLength < origLength) {
            data = await inflate(raw).catch(() => {
                throw new Error(`The WOFF ${tag.trim()} table could not be decompressed.`);
            });
            if (data.length !== origLength) throw new Error(`The WOFF ${tag.trim()} table has the wrong size after decompression.`);
        }
        tables.set(tag, data);
        directory.push({ tag, length: origLength, compressedLength: compLength });
    }
    return { tables, directory };
}

function base128(file: Reader, cursor: { at: number }) {
    let value = 0;
    for (let i = 0; i < 5; i++) {
        const byte = file.u8(cursor.at++);
        if (i === 0 && byte === 0x80) throw new Error("The WOFF2 directory is damaged.");
        value = value * 128 + (byte & 0x7f);
        if (!(byte & 0x80)) return value;
    }
    throw new Error("The WOFF2 directory is damaged.");
}

async function readWoff2(file: Reader, brotli: Decompress | null) {
    const count = file.u16(12);
    const compressedSize = file.u32(20);
    if (count === 0 || count > 512) throw new Error("The WOFF2 table directory is damaged.");
    const cursor = { at: 48 };
    const entries: { tag: string; length: number; streamLength: number; transformed: boolean }[] = [];
    for (let i = 0; i < count; i++) {
        const flags = file.u8(cursor.at++);
        const known = flags & 0x3f;
        let tag: string;
        if (known === 63) {
            tag = file.tag(cursor.at);
            cursor.at += 4;
        } else tag = WOFF2_TAGS[known];
        const version = flags >> 6;
        const length = base128(file, cursor);
        const transformed = tag === "glyf" || tag === "loca" ? version === 0 : version !== 0;
        const streamLength = transformed ? base128(file, cursor) : length;
        entries.push({ tag, length, streamLength, transformed });
    }
    let fontCount = 1;
    if (file.tag(4) === "ttcf") {
        cursor.at += 4; // collection version
        fontCount = base128Like255(file, cursor);
    }
    const directory: FontTable[] = entries.map((e) => ({ tag: e.tag, length: e.length, transformed: e.transformed }));
    const tables = new Map<string, Uint8Array>();
    if (!brotli || fontCount > 1) return { tables, directory, fontCount, decompressed: false };
    let stream: Uint8Array;
    try {
        stream = await brotli(file.slice(cursor.at, compressedSize));
    } catch {
        return { tables, directory, fontCount, decompressed: false };
    }
    let at = 0;
    for (const e of entries) {
        if (at + e.streamLength > stream.length) throw new Error("The WOFF2 data is shorter than its directory says.");
        // Transformed glyf/loca/hmtx are not needed for metadata; untransformed tables are raw sfnt data.
        if (!e.transformed) tables.set(e.tag, stream.subarray(at, at + e.streamLength));
        at += e.streamLength;
    }
    return { tables, directory, fontCount, decompressed: true };
}

function base128Like255(file: Reader, cursor: { at: number }) {
    // 255UInt16 (WOFF2 collection header).
    const code = file.u8(cursor.at++);
    if (code === 253) {
        const v = file.u16(cursor.at);
        cursor.at += 2;
        return v;
    }
    if (code === 255) return file.u8(cursor.at++) + 253;
    if (code === 254) return file.u8(cursor.at++) + 506;
    return code;
}

function longDateTime(r: Reader, o: number) {
    const seconds = r.u32(o) * 2 ** 32 + r.u32(o + 4);
    const time = Date.UTC(1904, 0, 1) + seconds * 1000;
    if (!seconds || !Number.isFinite(time) || time > Date.UTC(2200, 0, 1)) return null;
    return new Date(time).toISOString().slice(0, 10);
}

const decoders: Record<string, TextDecoder> = {};
function decodeName(platform: number, encoding: number, bytes: Uint8Array) {
    if (platform === 0 || platform === 3) {
        return (decoders.utf16 ??= new TextDecoder("utf-16be")).decode(bytes);
    }
    if (platform === 1 && encoding === 0) {
        try {
            return (decoders.mac ??= new TextDecoder("macintosh")).decode(bytes);
        } catch {
            return new TextDecoder("latin1").decode(bytes);
        }
    }
    return null;
}

/** Best-language string for every name ID (including axis and instance names ≥ 256). */
function readNames(r: Reader): Map<number, string> {
    const count = r.u16(2);
    const storage = r.u16(4);
    const best = new Map<number, { rank: number; value: string }>();
    for (let i = 0; i < count; i++) {
        const o = 6 + i * 12;
        const platform = r.u16(o);
        const encoding = r.u16(o + 2);
        const language = r.u16(o + 4);
        const id = r.u16(o + 6);
        const length = r.u16(o + 8);
        const offset = r.u16(o + 10);
        if (storage + offset + length > r.length) continue;
        const rank = platform === 3 && language === 0x409 ? 0 : platform === 3 ? 1 : platform === 0 ? 2 : platform === 1 && language === 0 ? 3 : 9;
        if (rank === 9 || (best.get(id)?.rank ?? 10) <= rank) continue;
        const value = decodeName(platform, encoding, r.slice(storage + offset, length));
        if (value?.trim()) best.set(id, { rank, value: value.replace(/\u0000/g, "").trim() });
    }
    return new Map([...best.entries()].sort(([a], [b]) => a - b).map(([id, { value }]) => [id, value]));
}

const WEIGHT_NAMES: Record<number, string> = { 100: "Thin", 200: "Extra Light", 300: "Light", 400: "Regular", 500: "Medium", 600: "Semi Bold", 700: "Bold", 800: "Extra Bold", 900: "Black" };
export const weightName = (w: number) => WEIGHT_NAMES[Math.round(w / 100) * 100] ?? "";
export const WIDTH_PERCENT = [50, 62.5, 75, 87.5, 100, 112.5, 125, 150, 200];

function readOs2(r: Reader, report: FontReport) {
    const version = r.u16(0);
    report.weightClass = r.u16(4);
    report.widthClass = r.u16(6);
    const fsType = r.u16(8);
    const usage = fsType & 0xf;
    const embedding =
        usage === 0 ? "Installable (no embedding restrictions)" : usage & 0x2 ? "Restricted license: may not be embedded" : usage & 0x8 ? "Editable embedding" : usage & 0x4 ? "Preview & print embedding only" : "Unknown embedding value";
    const extra = [fsType & 0x100 ? "no subsetting" : "", fsType & 0x200 ? "bitmap embedding only" : ""].filter(Boolean);
    report.embedding = extra.length ? `${embedding}; ${extra.join(", ")}` : embedding;
    const vendor = r.tag(58).replace(/\u0000/g, "").trim();
    report.vendor = vendor || null;
    const fsSelection = r.u16(62);
    report.styleFlags = [
        [0x1, "Italic"],
        [0x20, "Bold"],
        [0x40, "Regular"],
        [0x80, "Uses typo metrics"],
        [0x200, "Oblique"],
    ]
        .filter(([bit]) => fsSelection & (bit as number))
        .map(([, label]) => label as string);
    Object.assign(report.metrics, {
        typoAscender: r.i16(68),
        typoDescender: r.i16(70),
        typoLineGap: r.i16(72),
        winAscent: r.u16(74),
        winDescent: r.u16(76),
    });
    if (version >= 2 && r.length >= 90) Object.assign(report.metrics, { xHeight: r.i16(86), capHeight: r.i16(88) });
}

function readCmap(r: Reader): [number, number][] {
    const count = r.u16(2);
    const subtables: { platform: number; encoding: number; offset: number; format: number }[] = [];
    for (let i = 0; i < count; i++) {
        const offset = r.u32(4 + i * 8 + 4);
        subtables.push({ platform: r.u16(4 + i * 8), encoding: r.u16(4 + i * 8 + 2), offset, format: r.u16(offset) });
    }
    const rank = (s: (typeof subtables)[number]) =>
        s.format === 12 && (s.platform === 3 || s.platform === 0) ? 0 : s.format === 4 && (s.platform === 3 || s.platform === 0) ? 1 : s.format === 6 || s.format === 0 ? 2 : 9;
    const chosen = subtables.filter((s) => rank(s) < 9).sort((a, b) => rank(a) - rank(b))[0];
    if (!chosen) return [];
    const codes: [number, number][] = [];
    const add = (start: number, end: number) => {
        const last = codes[codes.length - 1];
        if (last && start <= last[1] + 1) last[1] = Math.max(last[1], end);
        else codes.push([start, end]);
    };
    const o = chosen.offset;
    if (chosen.format === 12) {
        const groups = r.u32(o + 12);
        if (groups > 1_000_000) throw new Error("cmap damaged");
        for (let i = 0; i < groups; i++) {
            const g = o + 16 + i * 12;
            const start = r.u32(g);
            const end = Math.min(r.u32(g + 4), 0x10ffff);
            const glyph = r.u32(g + 8);
            if (end < start) continue;
            add(glyph === 0 ? start + 1 : start, end);
        }
    } else if (chosen.format === 4) {
        const segs = r.u16(o + 6) / 2;
        const ends = o + 14;
        const starts = ends + segs * 2 + 2;
        const deltas = starts + segs * 2;
        const rangeOffsets = deltas + segs * 2;
        for (let s = 0; s < segs; s++) {
            const end = r.u16(ends + s * 2);
            const start = r.u16(starts + s * 2);
            const delta = r.u16(deltas + s * 2);
            const ro = r.u16(rangeOffsets + s * 2);
            for (let c = start; c <= end && c !== 0xffff; c++) {
                let glyph: number;
                if (ro === 0) glyph = (c + delta) & 0xffff;
                else {
                    const at = rangeOffsets + s * 2 + ro + (c - start) * 2;
                    if (at + 2 > r.length) break;
                    glyph = r.u16(at);
                    if (glyph) glyph = (glyph + delta) & 0xffff;
                }
                if (glyph) add(c, c);
            }
        }
    } else if (chosen.format === 6) {
        const first = r.u16(o + 6);
        const n = r.u16(o + 8);
        for (let i = 0; i < n; i++) if (r.u16(o + 10 + i * 2)) add(first + i, first + i);
    } else {
        for (let c = 0; c < 256; c++) if (r.u8(o + 6 + c)) add(c, c);
    }
    return codes;
}

function overlap(ranges: readonly [number, number][], start: number, end: number) {
    let n = 0;
    for (const [a, b] of ranges) {
        const lo = Math.max(a, start);
        const hi = Math.min(b, end);
        if (hi >= lo) n += hi - lo + 1;
    }
    return n;
}

/** First `limit` code points covered by the font, for a glyph grid. */
export function sampleCodePoints(ranges: readonly [number, number][], limit = 256, from = 0x21) {
    const out: number[] = [];
    for (const [a, b] of ranges) {
        for (let c = Math.max(a, from); c <= b && out.length < limit; c++) {
            if ((c >= 0x7f && c < 0xa0) || (c >= 0xd800 && c <= 0xdfff)) continue;
            out.push(c);
        }
        if (out.length >= limit) break;
    }
    return out;
}

function readFvar(r: Reader, report: FontReport, names: Map<number, string>) {
    const axesOffset = r.u16(4);
    const axisCount = r.u16(8);
    const axisSize = r.u16(10);
    const instanceCount = r.u16(12);
    const instanceSize = r.u16(14);
    for (let i = 0; i < axisCount; i++) {
        const o = axesOffset + i * axisSize;
        const tag = r.tag(o);
        report.axes.push({ tag, min: r.fixed(o + 4), default: r.fixed(o + 8), max: r.fixed(o + 12), hidden: (r.u16(o + 16) & 1) === 1, name: names.get(r.u16(o + 18)) ?? AXIS_NAMES[tag] ?? tag });
    }
    for (let i = 0; i < instanceCount; i++) {
        const o = axesOffset + axisCount * axisSize + i * instanceSize;
        const id = r.u16(o);
        const coords = report.axes.map((a, k) => `${a.tag} ${round(r.fixed(o + 4 + k * 4))}`).join(", ");
        report.instances.push(names.get(id) ?? coords);
    }
}

const AXIS_NAMES: Record<string, string> = { wght: "Weight", wdth: "Width", ital: "Italic", slnt: "Slant", opsz: "Optical size", GRAD: "Grade", XHGT: "x-height", CASL: "Casual", MONO: "Monospace", CRSV: "Cursive", SOFT: "Softness", WONK: "Wonky" };

const round = (v: number) => Math.round(v * 100) / 100;

function readFeatures(r: Reader) {
    const listOffset = r.u16(6);
    if (!listOffset) return [];
    const count = r.u16(listOffset);
    const tags: string[] = [];
    for (let i = 0; i < Math.min(count, 2000); i++) tags.push(r.tag(listOffset + 2 + i * 6));
    return tags;
}

export const FEATURE_NAMES: Record<string, string> = {
    aalt: "Access all alternates", calt: "Contextual alternates", case: "Case-sensitive forms", ccmp: "Glyph composition", clig: "Contextual ligatures", cpsp: "Capital spacing",
    dlig: "Discretionary ligatures", dnom: "Denominators", frac: "Fractions", kern: "Kerning", liga: "Standard ligatures", lnum: "Lining figures", locl: "Localized forms",
    mark: "Mark positioning", mkmk: "Mark-to-mark positioning", numr: "Numerators", onum: "Oldstyle figures", ordn: "Ordinals", pnum: "Proportional figures",
    salt: "Stylistic alternates", sinf: "Scientific inferiors", smcp: "Small capitals", c2sc: "Capitals to small capitals", subs: "Subscript", sups: "Superscript",
    swsh: "Swash", tnum: "Tabular figures", zero: "Slashed zero", rlig: "Required ligatures", init: "Initial forms", medi: "Medial forms", fina: "Final forms", isol: "Isolated forms",
};

export function featureLabel(tag: string) {
    if (/^ss\d\d$/.test(tag)) return `Stylistic set ${Number(tag.slice(2))}`;
    if (/^cv\d\d$/.test(tag)) return `Character variant ${Number(tag.slice(2))}`;
    return FEATURE_NAMES[tag] ?? tag;
}

/** Features worth toggling in a preview (positioning and required shaping are always on). */
export function toggleableFeatures(tags: readonly string[]) {
    const always = new Set(["ccmp", "locl", "mark", "mkmk", "rlig", "init", "medi", "fina", "isol", "aalt", "abvm", "blwm", "rclt", "curs", "dist", "abvs", "blws", "pres", "psts", "akhn", "rphf", "half", "pstf", "vatu", "cjct", "nukt", "blwf", "pref", "abvf"]);
    return tags.filter((t) => !always.has(t));
}

export type FontCssInput = Pick<FontReport, "format" | "family" | "subfamily" | "weightClass" | "widthClass" | "styleFlags" | "axes" | "italicAngle">;

export function fontFaceCss(report: FontCssInput, fileName: string) {
    const format = { woff2: "woff2", woff: "woff", truetype: "truetype", opentype: "opentype", collection: "collection" }[report.format];
    const wght = report.axes.find((a) => a.tag === "wght");
    const wdth = report.axes.find((a) => a.tag === "wdth");
    const slnt = report.axes.find((a) => a.tag === "slnt");
    const italic = report.styleFlags.includes("Italic") || report.axes.some((a) => a.tag === "ital" && a.default === 1) || /italic/i.test(report.subfamily);
    const style = slnt ? `oblique ${round(-slnt.max)}deg ${round(-slnt.min)}deg` : italic ? "italic" : (report.italicAngle ?? 0) !== 0 ? `oblique ${round(-(report.italicAngle ?? 0))}deg` : "normal";
    const lines = [
        "@font-face {",
        `  font-family: "${(report.family || "Custom font").replace(/["\\]/g, "")}";`,
        `  src: url("${fileName.replace(/["\\]/g, "")}") format("${format}");`,
        `  font-weight: ${wght ? `${round(wght.min)} ${round(wght.max)}` : (report.weightClass ?? 400)};`,
        `  font-style: ${style};`,
        ...(wdth ? [`  font-stretch: ${round(wdth.min)}% ${round(wdth.max)}%;`] : report.widthClass && report.widthClass !== 5 ? [`  font-stretch: ${WIDTH_PERCENT[report.widthClass - 1] ?? 100}%;`] : []),
        "  font-display: swap;",
        "}",
    ];
    return lines.join("\n");
}

/**
 * Brotli for WOFF2: the Compression Streams API where the browser has it,
 * otherwise the pure-JS decoder (loaded only when a WOFF2 file is opened).
 */
export async function loadBrotli(): Promise<Decompress> {
    try {
        new DecompressionStream("brotli" as CompressionFormat);
        return async (data) => {
            const stream = new Blob([data as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream("brotli" as CompressionFormat));
            return new Uint8Array(await new Response(stream).arrayBuffer());
        };
    } catch {
        const decompress = (await import("brotli/decompress")).default;
        return (data) => decompress(data);
    }
}
