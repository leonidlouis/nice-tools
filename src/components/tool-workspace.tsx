"use client";

import dynamic from "next/dynamic";
import type { ComponentType } from "react";
import type { ActionModule } from "@/lib/tool-action-modules";
import type { ToolField } from "@/lib/tool-action-types";

/**
 * One code-split chunk per workspace: a tool page server-renders and downloads
 * only the workspace its engine uses, not all of them.
 */
const workspaces = {
    "business-document": dynamic(() => import("./business-document-workspace").then((m) => m.BusinessDocumentWorkspace)),
    clip: dynamic(() => import("./media/clip-workspace").then((m) => m.ClipWorkspace)),
    codes: dynamic(() => import("./codes/code-workspace").then((m) => m.CodeWorkspace)),
    csv: dynamic(() => import("./csv-workspace").then((m) => m.CsvWorkspace)),
    design: dynamic(() => import("./design/design-workspace").then((m) => m.DesignWorkspace)),
    encryption: dynamic(() => import("./local-encryption-workspace").then((m) => m.LocalEncryptionWorkspace)),
    files: dynamic(() => import("./files/file-workspace").then((m) => m.FileWorkspace)),
    icon: dynamic(() => import("./image/icon-workspace").then((m) => m.IconWorkspace)),
    image: dynamic(() => import("./image/image-workspace").then((m) => m.ImageWorkspace)),
    "image-composition": dynamic(() => import("./image/image-composition-workspace").then((m) => m.ImageCompositionWorkspace)),
    "image-sharing": dynamic(() => import("./image/image-sharing-workspace").then((m) => m.ImageSharingWorkspace)),
    markdown: dynamic(() => import("./markdown-workspace").then((m) => m.MarkdownWorkspace)),
    media: dynamic(() => import("./media/media-workspace").then((m) => m.MediaWorkspace)),
    "pdf-conversion": dynamic(() => import("./pdf/pdf-conversion-workspace").then((m) => m.PdfConversionWorkspace)),
    "pdf-editor": dynamic(() => import("./pdf/pdf-editor-workspace").then((m) => m.PdfEditorWorkspace)),
    "pdf-imposition": dynamic(() => import("./pdf/pdf-imposition-workspace").then((m) => m.PdfImpositionWorkspace)),
    "pdf-layout": dynamic(() => import("./pdf/pdf-layout-workspace").then((m) => m.PdfLayoutWorkspace)),
    "pdf-preflight": dynamic(() => import("./pdf/pdf-preflight-workspace").then((m) => m.PdfPreflightWorkspace)),
    "pdf-redaction": dynamic(() => import("./pdf/pdf-redaction-workspace").then((m) => m.PdfRedactionWorkspace)),
    photo: dynamic(() => import("./image/photo-workspace").then((m) => m.PhotoWorkspace)),
    "quick-image": dynamic(() => import("./image/quick-image-workspace").then((m) => m.QuickImageWorkspace)),
    "release-pack": dynamic(() => import("./screenshot/release-pack-workspace").then((m) => m.ReleasePackWorkspace)),
    screenshot: dynamic(() => import("./screenshot/screenshot-workspace").then((m) => m.ScreenshotWorkspace)),
    "social-image": dynamic(() => import("./social/social-image-workspace").then((m) => m.SocialImageWorkspace)),
    subtitles: dynamic(() => import("./media/subtitle-workspace").then((m) => m.SubtitleWorkspace)),
} satisfies Record<string, ComponentType<{ slug: string }>>;

const ActionWorkspace = dynamic(() => import("./action-workspace").then((m) => m.ActionWorkspace));

export type WorkspaceEngine = "action" | keyof typeof workspaces;
export type ActionSpec = { fields: readonly ToolField[]; module: ActionModule };

export function ToolWorkspace({ engine, slug, action }: { engine: WorkspaceEngine; slug: string; action?: ActionSpec }) {
    if (engine === "action") return action ? <ActionWorkspace slug={slug} {...action} /> : null;
    const Workspace = workspaces[engine];
    return <Workspace slug={slug} />;
}
