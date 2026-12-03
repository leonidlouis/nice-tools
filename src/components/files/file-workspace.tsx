"use client";

import { DuplicateFiles, FileCompare, FileInspector, FileSizeAnalyzer, FileTypeDetector, FolderInspector, HexViewer } from "./inspect-views";
import { BatchRename, ZipBrowser, ZipCreate, ZipTool } from "./zip-views";

const views: Record<string, () => React.ReactNode> = {
    "file-inspector": FileInspector,
    "zip-tool": ZipTool,
    "zip-create": ZipCreate,
    "file-type-detector": FileTypeDetector,
    "file-size-analyzer": FileSizeAnalyzer,
    "batch-rename": BatchRename,
    "duplicate-files": DuplicateFiles,
    "file-compare": FileCompare,
    "folder-inspector": FolderInspector,
    "zip-browser": ZipBrowser,
    "hex-viewer": HexViewer,
};

export function FileWorkspace({ slug }: { slug: string }) {
    const View = views[slug];
    if (!View) throw new Error(`No file workspace for ${slug}.`);
    return <View />;
}
