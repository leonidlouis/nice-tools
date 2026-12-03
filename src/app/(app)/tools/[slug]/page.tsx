import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CATEGORIES, TOOLS, getTool, type ToolEngine } from "@/lib/catalog";
import { TOOL_REFERENCES } from "@/lib/catalog-wave-5";
import { CATEGORY_ICONS } from "@/components/category-icon";
import { ActionWorkspace } from "@/components/action-workspace";
import { BusinessDocumentWorkspace } from "@/components/business-document-workspace";
import { CodeWorkspace } from "@/components/codes/code-workspace";
import { CsvWorkspace } from "@/components/csv-workspace";
import { DesignWorkspace } from "@/components/design/design-workspace";
import { FileWorkspace } from "@/components/files/file-workspace";
import { IconWorkspace } from "@/components/image/icon-workspace";
import { ImageCompositionWorkspace } from "@/components/image/image-composition-workspace";
import { ImageSharingWorkspace } from "@/components/image/image-sharing-workspace";
import { ImageWorkspace } from "@/components/image/image-workspace";
import { PhotoWorkspace } from "@/components/image/photo-workspace";
import { QuickImageWorkspace } from "@/components/image/quick-image-workspace";
import { LocalEncryptionWorkspace } from "@/components/local-encryption-workspace";
import { MarkdownWorkspace } from "@/components/markdown-workspace";
import { ClipWorkspace } from "@/components/media/clip-workspace";
import { MediaWorkspace } from "@/components/media/media-workspace";
import { SubtitleWorkspace } from "@/components/media/subtitle-workspace";
import { PdfConversionWorkspace } from "@/components/pdf/pdf-conversion-workspace";
import { PdfEditorWorkspace } from "@/components/pdf/pdf-editor-workspace";
import { PdfImpositionWorkspace } from "@/components/pdf/pdf-imposition-workspace";
import { PdfLayoutWorkspace } from "@/components/pdf/pdf-layout-workspace";
import { PdfPreflightWorkspace } from "@/components/pdf/pdf-preflight-workspace";
import { PdfRedactionWorkspace } from "@/components/pdf/pdf-redaction-workspace";
import { ScreenshotWorkspace } from "@/components/screenshot/screenshot-workspace";
import { ReleasePackWorkspace } from "@/components/screenshot/release-pack-workspace";
import { SocialImageWorkspace } from "@/components/social/social-image-workspace";

const workspaces = {
    action: ActionWorkspace,
    "business-document": BusinessDocumentWorkspace,
    clip: ClipWorkspace,
    codes: CodeWorkspace,
    csv: CsvWorkspace,
    design: DesignWorkspace,
    encryption: LocalEncryptionWorkspace,
    files: FileWorkspace,
    icon: IconWorkspace,
    image: ImageWorkspace,
    "image-composition": ImageCompositionWorkspace,
    "image-sharing": ImageSharingWorkspace,
    markdown: MarkdownWorkspace,
    media: MediaWorkspace,
    "pdf-conversion": PdfConversionWorkspace,
    "pdf-editor": PdfEditorWorkspace,
    "pdf-imposition": PdfImpositionWorkspace,
    "pdf-layout": PdfLayoutWorkspace,
    "pdf-preflight": PdfPreflightWorkspace,
    "pdf-redaction": PdfRedactionWorkspace,
    photo: PhotoWorkspace,
    "quick-image": QuickImageWorkspace,
    "release-pack": ReleasePackWorkspace,
    screenshot: ScreenshotWorkspace,
    "social-image": SocialImageWorkspace,
    subtitles: SubtitleWorkspace,
};

const printTools = ["pdf-preflight", "pdf-booklet", "pdf-n-up", "pdf-margins"];

function isWorkspace(engine: ToolEngine): engine is keyof typeof workspaces {
    return Object.hasOwn(workspaces, engine);
}

export const dynamicParams = false;

export function generateStaticParams() {
    return TOOLS.filter((tool) => isWorkspace(tool.engine)).map((tool) => ({ slug: tool.slug }));
}

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
    const tool = getTool((await params).slug);
    if (!tool) return {};
    return {
        title: tool.title,
        description: `${tool.description} Runs locally in your browser.`,
        alternates: { canonical: tool.href },
    };
}

export default async function ToolPage({ params }: Props) {
    const tool = getTool((await params).slug);
    if (!tool || !isWorkspace(tool.engine)) notFound();
    const Workspace = workspaces[tool.engine];

    const category = CATEGORIES.find((c) => c.id === tool.category)!;
    const Icon = CATEGORY_ICONS[tool.category];
    const choices = printTools.includes(tool.slug)
        ? printTools.flatMap(slug => getTool(slug) ?? [])
        : TOOLS.filter(t => t.category === tool.category);
    const related = choices.filter(t => t.slug !== tool.slug).slice(0, 8);
    const reference = TOOL_REFERENCES[tool.slug];

    return (
        <div className="mx-auto w-full max-w-6xl space-y-6 px-4 py-6 sm:py-8">
            <header className="space-y-1">
                <Link
                    href={`/#${category.id}`}
                    prefetch={false}
                    className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
                >
                    <Icon className="size-3.5 text-primary" />
                    {category.label}
                </Link>
                <h1 className="font-heading text-2xl font-bold tracking-tight">{tool.title}</h1>
                <p className="text-sm text-muted-foreground">{tool.description} Runs locally — nothing is uploaded.</p>
            </header>

            <Workspace slug={tool.slug} />

            {reference && (
                <a href={reference.href} target="_blank" rel="noreferrer" className="inline-block text-xs text-primary underline underline-offset-2">
                    {reference.label}
                </a>
            )}

            <nav aria-label="Related tools" className="space-y-2 border-t pt-6">
                <h2 className="text-xs font-medium text-muted-foreground">More {category.label.toLowerCase()} tools</h2>
                <div className="flex flex-wrap gap-2">
                    {related.map((t) => (
                        <Link key={t.slug} href={t.href} prefetch={false} className="border px-2.5 py-1 text-xs hover:bg-muted">
                            {t.title}
                        </Link>
                    ))}
                </div>
            </nav>
        </div>
    );
}
