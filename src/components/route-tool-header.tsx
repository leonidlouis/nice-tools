import Link from "next/link";
import { CATEGORIES, TOOLS, getTool } from "@/lib/catalog";
import { familyClasses } from "@/lib/category-family";
import { ToolHeader } from "@/components/tool-header";

/** The tool page header for standalone route tools, read from the catalog entry. */
export function RouteToolHeader({ slug }: { slug: string }) {
    const tool = getTool(slug);
    if (!tool) return null;
    const category = CATEGORIES.find((c) => c.id === tool.category)!;
    const count = TOOLS.filter((t) => t.category === tool.category).length;
    return (
        <ToolHeader
            crumb={
                <Link href={`/#${category.id}`} prefetch={false} className="group inline-flex items-center gap-2 text-xs font-semibold text-muted-foreground hover:text-foreground">
                    <span aria-hidden className={`size-2 rounded-[2px] ${familyClasses(tool.category).swatch}`} />
                    <span className="group-hover:underline group-hover:underline-offset-2">{category.label}</span>
                    <span aria-hidden>·</span>
                    {count} tools
                </Link>
            }
            title={tool.title}
            description={`${tool.description} Runs locally — nothing is uploaded.`}
        />
    );
}
