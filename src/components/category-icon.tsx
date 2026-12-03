import { Braces, Clapperboard, Code2, Files, FileText, ImageIcon, Palette, Ruler, ShieldCheck, Type, type LucideIcon } from "lucide-react";
import type { CategoryId } from "@/lib/catalog";

export const CATEGORY_ICONS: Record<CategoryId, LucideIcon> = {
    images: ImageIcon,
    design: Palette,
    pdf: FileText,
    files: Files,
    data: Braces,
    developer: Code2,
    text: Type,
    security: ShieldCheck,
    media: Clapperboard,
    utilities: Ruler,
};
