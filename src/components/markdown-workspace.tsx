"use client";

import { useEffect, useId, useRef, useState, type ComponentType } from "react";
import {
    Bold,
    Check,
    Code,
    Copy,
    Download,
    FileUp,
    Heading2,
    Italic,
    Link,
    List,
    ListChecks,
    ListOrdered,
    Quote,
    ShieldCheck,
} from "lucide-react";
import { renderMarkdown, type RenderedMarkdown } from "@/lib/markdown-tool-actions";
import { useToolFile } from "@/lib/tool-file-input";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { downloadBlob } from "@/lib/download";
import { panel, stage } from "@/components/workbench";

const SAMPLE = `# Project notes

Write **Markdown** on the left and the preview updates as you type.

- [x] Headings, lists and tables
- [ ] Remote images stay blocked

| Tool | Runs |
| --- | --- |
| Preview | Locally |

> Nothing you type leaves this page.
`;

/** Content styles for the sanitized preview; no external stylesheet or font is involved. */
const PROSE =
    "min-w-0 text-sm leading-relaxed break-words [&_a]:text-accent-text [&_a]:underline [&_a]:underline-offset-2 " +
    "[&_blockquote]:border-l-2 [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground [&_code]:rounded-sm [&_code]:bg-muted [&_code]:px-1 [&_code]:font-mono [&_code]:text-xs " +
    "[&_h1]:mt-6 [&_h1]:mb-3 [&_h1]:text-2xl [&_h1]:font-semibold [&_h2]:mt-5 [&_h2]:mb-2 [&_h2]:text-xl [&_h2]:font-semibold " +
    "[&_h3]:mt-4 [&_h3]:mb-2 [&_h3]:text-lg [&_h3]:font-semibold [&_h4]:mt-3 [&_h4]:font-semibold [&_h5]:font-semibold [&_h6]:font-semibold " +
    "[&_hr]:my-4 [&_hr]:border-border [&_img]:max-w-full [&_img]:text-muted-foreground [&_img]:italic [&_li]:my-0.5 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-6 " +
    "[&_p]:my-2 [&_pre]:my-3 [&_pre]:overflow-x-auto [&_pre]:bg-muted [&_pre]:p-3 [&_pre_code]:bg-transparent [&_pre_code]:p-0 " +
    "[&_table]:my-3 [&_table]:block [&_table]:overflow-x-auto [&_td]:border [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:bg-muted [&_th]:px-2 [&_th]:py-1 [&_th]:text-left " +
    "[&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-6 [&_li:has(>input)]:list-none [&_input]:mr-1.5 [&>*:first-child]:mt-0";

type Edit = { prefix: string; suffix?: string; placeholder: string; lines?: boolean };
type ToolbarItem = Edit & { label: string; icon: ComponentType; shortcut?: string };

const TOOLBAR: ToolbarItem[] = [
    { label: "Heading", icon: Heading2, prefix: "## ", placeholder: "Heading", lines: true },
    { label: "Bold", icon: Bold, prefix: "**", suffix: "**", placeholder: "bold text", shortcut: "b" },
    { label: "Italic", icon: Italic, prefix: "_", suffix: "_", placeholder: "italic text", shortcut: "i" },
    { label: "Link", icon: Link, prefix: "[", suffix: "](https://)", placeholder: "link text", shortcut: "k" },
    { label: "Inline code", icon: Code, prefix: "`", suffix: "`", placeholder: "code" },
    { label: "Quote", icon: Quote, prefix: "> ", placeholder: "Quote", lines: true },
    { label: "Bulleted list", icon: List, prefix: "- ", placeholder: "Item", lines: true },
    { label: "Numbered list", icon: ListOrdered, prefix: "1. ", placeholder: "Item", lines: true },
    { label: "Task list", icon: ListChecks, prefix: "- [ ] ", placeholder: "Task", lines: true },
];

/** Applies a toolbar edit to the current selection and returns the new text and selection. */
function applyEdit(text: string, start: number, end: number, edit: Edit) {
    if (edit.lines) {
        const from = text.lastIndexOf("\n", start - 1) + 1;
        const selected = text.slice(from, end) || edit.placeholder;
        const replaced = selected.split("\n").map((line) => edit.prefix + line).join("\n");
        return { text: text.slice(0, from) + replaced + text.slice(end), start: from, end: from + replaced.length };
    }
    const selected = text.slice(start, end) || edit.placeholder;
    const suffix = edit.suffix ?? "";
    const next = text.slice(0, start) + edit.prefix + selected + suffix + text.slice(end);
    return { text: next, start: start + edit.prefix.length, end: start + edit.prefix.length + selected.length };
}

/**
 * Markdown editor and preview. Text stays in component state and renders
 * through the sanitizer in markdown-tool-actions, so the preview cannot run
 * scripts or load remote images, frames, styles or fonts.
 */
export function MarkdownWorkspace({ slug }: { slug: string }) {
    const editor = slug === "markdown-editor";
    const inputId = useId();
    const textarea = useRef<HTMLTextAreaElement>(null);
    const fileInput = useRef<HTMLInputElement>(null);
    const [markdown, setMarkdown] = useState(editor ? SAMPLE : "");
    const [rendered, setRendered] = useState<RenderedMarkdown | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [copied, setCopied] = useState<string | null>(null);

    useEffect(() => {
        const timer = setTimeout(() => {
            try {
                setRendered(renderMarkdown(markdown));
                setError(null);
            } catch (e) {
                setRendered(null);
                setError(e instanceof Error ? e.message : "The preview could not be rendered.");
            }
        }, 120);
        return () => clearTimeout(timer);
    }, [markdown]);

    const edit = (item: Edit) => {
        const field = textarea.current;
        if (!field) return;
        const next = applyEdit(markdown, field.selectionStart, field.selectionEnd, item);
        setMarkdown(next.text);
        requestAnimationFrame(() => {
            field.focus();
            field.setSelectionRange(next.start, next.end);
        });
    };

    const copy = async (label: string, text: string) => {
        await navigator.clipboard.writeText(text);
        setCopied(label);
        setTimeout(() => setCopied(null), 1500);
    };

    const openFile = async (file: File | undefined) => {
        if (!file) return;
        try {
            setMarkdown(await file.text());
        } catch {
            setError("The file could not be read.");
        } finally {
            if (fileInput.current) fileInput.current.value = "";
        }
    };
    useToolFile(file => void openFile(file));

    const html = rendered?.html ?? "";

    return (
        <div className="grid gap-6 lg:grid-cols-2">
            <section aria-label="Input" className={`flex min-w-0 flex-col gap-3 ${panel}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <Label htmlFor={inputId}>Markdown</Label>
                    <div className="flex gap-2">
                        <input
                            ref={fileInput}
                            type="file"
                            accept=".md,.markdown,.mdown,.txt,text/markdown,text/plain"
                            className="sr-only"
                            tabIndex={-1}
                            aria-hidden
                            onChange={(e) => void openFile(e.target.files?.[0])}
                        />
                        <Button variant="outline" size="sm" onClick={() => fileInput.current?.click()}>
                            <FileUp />
                            Open file
                        </Button>
                        {editor && (
                            <>
                                <Button variant="outline" size="sm" onClick={() => void copy("markdown", markdown)} disabled={!markdown}>
                                    {copied === "markdown" ? <Check /> : <Copy />}
                                    {copied === "markdown" ? "Copied" : "Copy"}
                                </Button>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    disabled={!markdown}
                                    onClick={() => downloadBlob(new Blob([markdown], { type: "text/markdown;charset=utf-8" }), "document.md")}
                                >
                                    <Download />
                                    .md
                                </Button>
                            </>
                        )}
                    </div>
                </div>
                {editor && (
                    <div role="toolbar" aria-label="Formatting" aria-controls={inputId} className="flex flex-wrap gap-0.5 rounded-md border p-0.5">
                        {TOOLBAR.map((item) => (
                            <Tooltip key={item.label}>
                                <TooltipTrigger asChild>
                                    <Button variant="ghost" size="icon-sm" aria-label={item.label} onClick={() => edit(item)}>
                                        <item.icon />
                                    </Button>
                                </TooltipTrigger>
                                <TooltipContent>
                                    {item.label}
                                    {item.shortcut ? ` · ⌘${item.shortcut.toUpperCase()}` : ""}
                                </TooltipContent>
                            </Tooltip>
                        ))}
                    </div>
                )}
                <Textarea
                    ref={textarea}
                    id={inputId}
                    value={markdown}
                    onChange={(e) => setMarkdown(e.target.value)}
                    onKeyDown={(e) => {
                        if (!editor || !(e.metaKey || e.ctrlKey)) return;
                        const item = TOOLBAR.find((t) => t.shortcut === e.key.toLowerCase());
                        if (item) {
                            e.preventDefault();
                            edit(item);
                        }
                    }}
                    placeholder={editor ? "Write Markdown here." : "Paste Markdown or open a .md file."}
                    spellCheck={editor}
                    className="min-h-80 flex-1 font-mono text-xs lg:min-h-[32rem]"
                />
            </section>

            <section aria-label="Result" className={`flex min-w-0 flex-col p-4 sm:p-5 ${stage}`}>
                <Tabs defaultValue="preview" className="dark flex-1 text-foreground">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <TabsList>
                            <TabsTrigger value="preview">Preview</TabsTrigger>
                            <TabsTrigger value="html">HTML</TabsTrigger>
                        </TabsList>
                        <div className="flex gap-2">
                            <Button variant="outline" size="sm" onClick={() => void copy("html", html)} disabled={!html}>
                                {copied === "html" ? <Check /> : <Copy />}
                                {copied === "html" ? "Copied" : "Copy HTML"}
                            </Button>
                            <Button
                                variant="outline"
                                size="sm"
                                disabled={!html}
                                onClick={() => downloadBlob(new Blob([html], { type: "text/html;charset=utf-8" }), "document.html")}
                            >
                                <Download />
                                .html
                            </Button>
                        </div>
                    </div>
                    <p aria-live="polite" className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <ShieldCheck className="size-3.5" />
                        {rendered?.removed
                            ? `${rendered.removed.toLocaleString()} unsafe or remote item${rendered.removed === 1 ? "" : "s"} removed. Scripts, remote images, frames and styles never load.`
                            : "Scripts, remote images, frames and styles never load."}
                    </p>
                    {error ? (
                        <Alert variant="destructive" role="alert">
                            <AlertDescription>{error}</AlertDescription>
                        </Alert>
                    ) : (
                        <>
                            <TabsContent value="preview" className="min-h-80 rounded-md border bg-chassis-2 p-4 lg:min-h-[32rem]">
                                {html ? (
                                    <div className={PROSE} dangerouslySetInnerHTML={{ __html: html }} />
                                ) : (
                                    <p className="text-sm text-muted-foreground">The preview appears here.</p>
                                )}
                            </TabsContent>
                            <TabsContent value="html">
                                <Textarea
                                    readOnly
                                    aria-label="HTML output"
                                    value={html}
                                    placeholder="HTML appears here."
                                    className="min-h-80 font-mono text-xs lg:min-h-[32rem]"
                                />
                            </TabsContent>
                        </>
                    )}
                </Tabs>
            </section>
        </div>
    );
}
