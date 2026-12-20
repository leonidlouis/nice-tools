import type { CategoryId } from "@/lib/catalog";

/** Twelve categories share four color families instead of twelve competing hues. */
export type CategoryFamily = "visual" | "docs" | "code" | "sec";

export const CATEGORY_FAMILY: Record<CategoryId, CategoryFamily> = {
    images: "visual",
    design: "visual",
    media: "visual",
    social: "visual",
    pdf: "docs",
    files: "docs",
    business: "docs",
    data: "code",
    developer: "code",
    text: "code",
    security: "sec",
    utilities: "sec",
};

/** Literal class names so Tailwind sees them: swatch fill, text and tinted background. */
export const FAMILY_CLASSES: Record<CategoryFamily, { swatch: string; text: string; tint: string }> = {
    visual: { swatch: "bg-fam-visual", text: "text-fam-visual", tint: "bg-fam-visual-bg" },
    docs: { swatch: "bg-fam-docs", text: "text-fam-docs", tint: "bg-fam-docs-bg" },
    code: { swatch: "bg-fam-code", text: "text-fam-code", tint: "bg-fam-code-bg" },
    sec: { swatch: "bg-fam-sec", text: "text-fam-sec", tint: "bg-fam-sec-bg" },
};

export const familyClasses = (category: CategoryId) => FAMILY_CLASSES[CATEGORY_FAMILY[category]];
