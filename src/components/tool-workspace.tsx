"use client";

import { lazy, type ComponentType } from "react";
import type { ActionModule } from "@/lib/tool-action-modules";
import type { ToolField } from "@/lib/tool-action-types";

/**
 * One code-split chunk per workspace: a tool page server-renders and downloads
 * only the workspace its engine uses, not all of them.
 *
 * Plain React.lazy, rendered as the only child, rather than next/dynamic.
 * next/dynamic renders the lazy component as the second child of an internal
 * fragment. When that lazy child suspends during hydration, React replays it
 * and drops its slot in the useId tree path, so every useId inside the
 * workspace differs from the server HTML (a hydration mismatch). Its chunk
 * preload hints also point at chunks Turbopack never serves in dev (404s).
 */
function workspace<P>(load: () => Promise<ComponentType<P>>) {
    return lazy(() => load().then((Component) => ({ default: Component })));
}

const workspaces = {
    "business-document": workspace(() => import("./business-document-workspace").then((m) => m.BusinessDocumentWorkspace)),
    clip: workspace(() => import("./media/clip-workspace").then((m) => m.ClipWorkspace)),
    codes: workspace(() => import("./codes/code-workspace").then((m) => m.CodeWorkspace)),
    csv: workspace(() => import("./csv-workspace").then((m) => m.CsvWorkspace)),
    design: workspace(() => import("./design/design-workspace").then((m) => m.DesignWorkspace)),
    encryption: workspace(() => import("./local-encryption-workspace").then((m) => m.LocalEncryptionWorkspace)),
    files: workspace(() => import("./files/file-workspace").then((m) => m.FileWorkspace)),
    icon: workspace(() => import("./image/icon-workspace").then((m) => m.IconWorkspace)),
    image: workspace(() => import("./image/image-workspace").then((m) => m.ImageWorkspace)),
    "image-composition": workspace(() => import("./image/image-composition-workspace").then((m) => m.ImageCompositionWorkspace)),
    "image-sharing": workspace(() => import("./image/image-sharing-workspace").then((m) => m.ImageSharingWorkspace)),
    markdown: workspace(() => import("./markdown-workspace").then((m) => m.MarkdownWorkspace)),
    media: workspace(() => import("./media/media-workspace").then((m) => m.MediaWorkspace)),
    "pdf-conversion": workspace(() => import("./pdf/pdf-conversion-workspace").then((m) => m.PdfConversionWorkspace)),
    "pdf-editor": workspace(() => import("./pdf/pdf-editor-workspace").then((m) => m.PdfEditorWorkspace)),
    "pdf-imposition": workspace(() => import("./pdf/pdf-imposition-workspace").then((m) => m.PdfImpositionWorkspace)),
    "pdf-layout": workspace(() => import("./pdf/pdf-layout-workspace").then((m) => m.PdfLayoutWorkspace)),
    "pdf-preflight": workspace(() => import("./pdf/pdf-preflight-workspace").then((m) => m.PdfPreflightWorkspace)),
    "pdf-redaction": workspace(() => import("./pdf/pdf-redaction-workspace").then((m) => m.PdfRedactionWorkspace)),
    photo: workspace(() => import("./image/photo-workspace").then((m) => m.PhotoWorkspace)),
    "quick-image": workspace(() => import("./image/quick-image-workspace").then((m) => m.QuickImageWorkspace)),
    "release-pack": workspace(() => import("./screenshot/release-pack-workspace").then((m) => m.ReleasePackWorkspace)),
    screenshot: workspace(() => import("./screenshot/screenshot-workspace").then((m) => m.ScreenshotWorkspace)),
    "social-image": workspace(() => import("./social/social-image-workspace").then((m) => m.SocialImageWorkspace)),
    subtitles: workspace(() => import("./media/subtitle-workspace").then((m) => m.SubtitleWorkspace)),
} satisfies Record<string, ComponentType<{ slug: string }>>;

const ActionWorkspace = workspace(() => import("./action-workspace").then((m) => m.ActionWorkspace));

export type WorkspaceEngine = "action" | keyof typeof workspaces;
export type ActionSpec = { fields: readonly ToolField[]; module: ActionModule };

export function ToolWorkspace({ engine, slug, action }: { engine: WorkspaceEngine; slug: string; action?: ActionSpec }) {
    if (engine === "action") return action ? <ActionWorkspace slug={slug} {...action} /> : null;
    const Workspace = workspaces[engine];
    return <Workspace slug={slug} />;
}
