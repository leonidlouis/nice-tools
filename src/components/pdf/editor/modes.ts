import type { Stamp } from "@/lib/pdf/editor-pages";
import type { GridActions } from "./page-grid";
import type { Tool } from "./page-editor";

export type Panel =
    | "viewer" | "merge" | "split" | "extract" | "delete" | "reorder" | "rotate" | "duplicate" | "reverse"
    | "organize" | "blank" | "odd-even" | "interleave" | "annotate" | "sign" | "stamp" | "flatten" | "editor" | "studio";

export type Mode = {
    panel: Panel;
    /** Accepts more than one PDF. */
    multi?: boolean;
    grid?: (keyof GridActions)[];
    tools?: Tool[];
    stampKinds?: Stamp["kind"][];
    /** Stamps created when a file opens. */
    initialStamps?: Stamp["kind"][];
    /** Fixed single stamp tools hide add/remove. */
    singleStamp?: boolean;
    suffix: string;
    action: string;
};

const ALL_GRID: (keyof GridActions)[] = ["move", "rotate", "duplicate", "remove"];
const DRAW: Tool[] = ["select", "text", "note", "highlight", "rect", "ellipse", "line", "ink"];

export const MODES: Record<string, Mode> = {
    "pdf-studio": {
        panel: "studio", multi: true, grid: [...ALL_GRID, "edit"], tools: [...DRAW, "image"],
        stampKinds: ["watermark", "page-number", "header", "footer", "date"], suffix: "edited", action: "Save PDF",
    },
    "pdf-editor": {
        panel: "editor", multi: true, grid: [...ALL_GRID, "edit"], tools: [...DRAW, "image"],
        stampKinds: ["header", "footer", "page-number", "date", "watermark"], suffix: "edited", action: "Save PDF",
    },
    "pdf-viewer": { panel: "viewer", suffix: "", action: "" },
    "pdf-merge": { panel: "merge", multi: true, grid: ["move", "rotate", "remove"], suffix: "merged", action: "Merge PDFs" },
    "pdf-split": { panel: "split", suffix: "part", action: "Split PDF" },
    "pdf-extract": { panel: "extract", suffix: "extract", action: "Export pages" },
    "pdf-delete-pages": { panel: "delete", grid: ["remove"], suffix: "trimmed", action: "Save PDF" },
    "pdf-reorder": { panel: "reorder", grid: ["move"], suffix: "reordered", action: "Save PDF" },
    "pdf-rotate": { panel: "rotate", grid: ["rotate"], suffix: "rotated", action: "Save PDF" },
    "pdf-duplicate": { panel: "duplicate", grid: ["duplicate", "remove", "move"], suffix: "duplicated", action: "Save PDF" },
    "pdf-reverse": { panel: "reverse", suffix: "reversed", action: "Save PDF" },
    "pdf-organizer": { panel: "organize", multi: true, grid: ALL_GRID, suffix: "organized", action: "Save PDF" },
    "pdf-delete-blank": { panel: "blank", suffix: "no-blanks", action: "Save PDF" },
    "pdf-extract-odd-even": { panel: "odd-even", suffix: "odd", action: "Export pages" },
    "pdf-interleave": { panel: "interleave", multi: true, suffix: "interleaved", action: "Interleave PDFs" },
    "pdf-annotate": { panel: "annotate", tools: DRAW, suffix: "annotated", action: "Save PDF" },
    "pdf-sign": { panel: "sign", tools: ["image", "select", "text", "ink"], suffix: "signed", action: "Save PDF" },
    "pdf-watermark": { panel: "stamp", stampKinds: ["watermark"], initialStamps: ["watermark"], singleStamp: true, suffix: "watermarked", action: "Save PDF" },
    "pdf-page-numbers": { panel: "stamp", stampKinds: ["page-number"], initialStamps: ["page-number"], singleStamp: true, suffix: "numbered", action: "Save PDF" },
    "pdf-header-footer": { panel: "stamp", stampKinds: ["header", "footer"], initialStamps: ["header", "footer"], suffix: "header-footer", action: "Save PDF" },
    "pdf-add-date": { panel: "stamp", stampKinds: ["date"], initialStamps: ["date"], singleStamp: true, suffix: "dated", action: "Save PDF" },
    "pdf-flatten": { panel: "flatten", suffix: "flattened", action: "Flatten PDF" },
};

export const PDF_EDITOR_SLUGS = Object.keys(MODES);
