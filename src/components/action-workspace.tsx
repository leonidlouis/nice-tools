"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Check, Copy, Download, Loader2, Play } from "lucide-react";
import { loadToolAction, type ActionModule } from "@/lib/tool-action-modules";
import type { ToolField, ToolOutput } from "@/lib/tool-action-types";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { downloadBlob } from "@/lib/download";
import { sendEvent } from "@/lib/analytics";
import { cn } from "@/lib/utils";

/**
 * Generic single-tool workspace for text/file actions. Field values and files
 * live only in component state: nothing is persisted or sent anywhere.
 * The server renders the fields; the action's module loads in the browser on first run.
 */
export function ActionWorkspace({ slug, fields, module }: { slug: string; fields: readonly ToolField[]; module: ActionModule }) {
    const [values, setValues] = useState<Record<string, string>>(() =>
        Object.fromEntries(fields.filter((f) => f.kind !== "file").map((f) => [f.name, initialValue(f)])),
    );
    const [files, setFiles] = useState<Record<string, File>>({});
    const [output, setOutput] = useState<ToolOutput | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [pending, setPending] = useState(false);
    const [touched, setTouched] = useState(false);
    const [copied, setCopied] = useState(false);
    const runId = useRef(0);
    const errorRef = useRef<HTMLDivElement>(null);

    const run = useCallback(
        async (focusError: boolean) => {
            const id = ++runId.current;
            setPending(true);
            try {
                const action = await loadToolAction(module, slug);
                const result = await action.run({ values, files });
                if (id !== runId.current) return;
                setOutput(result);
                setError(null);
                if (focusError) sendEvent("tool_run");
            } catch (e) {
                if (id !== runId.current) return;
                setOutput(null);
                setError(e instanceof Error ? e.message : "Something went wrong.");
                if (focusError) requestAnimationFrame(() => errorRef.current?.focus());
            } finally {
                if (id === runId.current) setPending(false);
            }
        },
        [slug, module, values, files],
    );

    // Live result: rerun shortly after any input change.
    useEffect(() => {
        const timer = setTimeout(() => void run(false), 200);
        return () => clearTimeout(timer);
    }, [run]);

    const setValue = (name: string, value: string) => {
        setTouched(true);
        setValues((v) => ({ ...v, [name]: value }));
    };
    const setFile = (name: string, file: File | undefined) => {
        setTouched(true);
        setFiles((f) => {
            const next = { ...f };
            if (file) next[name] = file;
            else delete next[name];
            return next;
        });
    };

    const copy = async () => {
        if (!output) return;
        await navigator.clipboard.writeText(output.text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
    };

    const download = () => {
        if (!output) return;
        downloadBlob(new Blob([output.text], { type: "text/plain;charset=utf-8" }), `${slug}.${output.extension ?? "txt"}`);
    };

    if (fields.length === 0) {
        return (
            <Alert variant="destructive">
                <AlertDescription>This tool is unavailable right now.</AlertDescription>
            </Alert>
        );
    }

    // Big inputs (text areas, files) go in the input pane and small settings in the strip.
    // Tools with only small fields (calculators, generators) show them all in the input pane.
    const hasBig = fields.some(isBig);
    const paneFields = hasBig ? fields.filter(isBig) : fields;
    const stripFields = hasBig ? fields.filter((f) => !isBig(f)) : [];
    const showError = Boolean(error && touched);
    const status = pending ? "Running…" : showError ? "Error" : output ? "Ready" : "";

    const control = (field: ToolField, layout: Layout) => (
        <FieldControl
            key={field.name}
            field={field}
            layout={layout}
            value={values[field.name] ?? ""}
            file={files[field.name]}
            onValue={(v) => setValue(field.name, v)}
            onFile={(f) => setFile(field.name, f)}
        />
    );

    return (
        <form
            className="flex flex-col gap-4"
            autoComplete="off"
            onSubmit={(e) => {
                e.preventDefault();
                setTouched(true);
                void run(true);
            }}
            onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                    e.preventDefault();
                    setTouched(true);
                    void run(true);
                }
            }}
        >
            <div className="flex flex-wrap items-center gap-x-5 gap-y-3 rounded-lg border-[1.5px] border-frame bg-card px-4 py-3 shadow-plate">
                {stripFields.map((f) => control(f, "strip"))}
                <div className="ml-auto flex items-center gap-3">
                    <span className="hidden text-xs text-muted-foreground sm:inline">
                        Updates as you type · <Kbd>⌘</Kbd> <Kbd>Enter</Kbd> to rerun
                    </span>
                    <span className="min-w-14 font-mono text-xs text-muted-foreground" aria-hidden>
                        {status}
                    </span>
                    <Button type="submit" disabled={pending}>
                        {pending ? <Loader2 className="animate-spin" /> : <Play />}
                        Run
                    </Button>
                </div>
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
                <section
                    aria-label="Input"
                    className="flex min-w-0 flex-col overflow-hidden rounded-lg border-[1.5px] border-frame bg-card shadow-plate"
                >
                    {hasBig ? (
                        paneFields.map((f) => control(f, "pane"))
                    ) : (
                        <>
                            <PaneHeader>
                                <h2 className="text-sm font-bold">Inputs</h2>
                            </PaneHeader>
                            <div className="grid content-start gap-4 p-4 sm:grid-cols-2">{paneFields.map((f) => control(f, "stack"))}</div>
                        </>
                    )}
                </section>

                <section
                    aria-label="Result"
                    className="flex min-w-0 flex-col overflow-hidden rounded-lg border-[1.5px] border-frame bg-chassis text-on-chassis shadow-plate"
                >
                    <div className="flex min-h-12 items-center justify-between gap-2 border-b border-chassis-border bg-chassis-2 px-4 py-2">
                        <h2 className="text-sm font-bold">Result</h2>
                        <div className="flex gap-2">
                            <Button variant="outline" size="sm" onClick={copy} disabled={!output} className={onChassisButton}>
                                {copied ? <Check /> : <Copy />}
                                {copied ? "Copied" : "Copy"}
                            </Button>
                            <Button variant="outline" size="sm" onClick={download} disabled={!output} className={onChassisButton}>
                                <Download />
                                Download{output?.extension ? ` .${output.extension}` : ""}
                            </Button>
                        </div>
                    </div>
                    {/* Dark tokens inside the stage so error and success colors keep their contrast in light mode. */}
                    <div className="dark flex flex-1 flex-col">
                        {showError ? (
                            <div ref={errorRef} tabIndex={-1} className="flex-1 p-4 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
                                <Alert variant="destructive" role="alert">
                                    <AlertDescription className="font-mono">{error}</AlertDescription>
                                </Alert>
                            </div>
                        ) : (
                            <Textarea
                                readOnly
                                aria-label="Output"
                                value={output?.text ?? ""}
                                placeholder="Output appears here."
                                className={cn(
                                    "max-h-[70vh] flex-1 resize-none rounded-none border-0 bg-transparent px-4 py-3 font-mono text-xs leading-relaxed text-on-chassis placeholder:text-on-chassis-muted focus-visible:ring-2 focus-visible:ring-inset md:text-xs",
                                    hasBig ? "min-h-64 lg:min-h-96" : "min-h-40",
                                )}
                            />
                        )}
                        <p
                            aria-live="polite"
                            className={cn(
                                "border-t border-chassis-border px-4 py-2 font-mono text-xs empty:hidden",
                                showError ? "text-destructive" : "text-success",
                            )}
                        >
                            {showError ? "" : (output?.summary ?? "")}
                        </p>
                    </div>
                </section>
            </div>
        </form>
    );
}

type Layout = "strip" | "pane" | "stack";

/** Light plates on the dark stage; disabled ones sink into it instead of turning grey-on-grey. */
const onChassisButton =
    "text-foreground disabled:border-chassis-border disabled:bg-chassis-2 disabled:text-on-chassis-muted disabled:opacity-100 disabled:shadow-none";

const isBig = (f: ToolField) => f.kind === "textarea" || f.kind === "file";

function initialValue(field: ToolField) {
    if (field.initial !== undefined) return field.initial;
    if (field.kind === "checkbox") return "false";
    if (field.kind === "select") return field.options?.[0]?.value ?? "";
    return "";
}

function PaneHeader({ children }: { children: React.ReactNode }) {
    return (
        <div className="flex min-h-12 items-center justify-between gap-2 border-b border-border bg-muted px-4 py-2">{children}</div>
    );
}

function FieldControl({
    field,
    layout,
    value,
    file,
    onValue,
    onFile,
}: {
    field: ToolField;
    layout: Layout;
    value: string;
    file?: File;
    onValue: (value: string) => void;
    onFile: (file: File | undefined) => void;
}) {
    const id = useId();
    const inline = layout === "strip";
    const wrap = inline ? "flex items-center gap-2" : "flex flex-col gap-1.5";
    const label = (
        <Label htmlFor={id} className={inline ? "text-xs font-semibold" : undefined}>
            {field.label}
        </Label>
    );

    switch (field.kind) {
        case "checkbox":
            return (
                <div className="flex items-center gap-2">
                    <Checkbox id={id} checked={value === "true"} onCheckedChange={(c) => onValue(c === true ? "true" : "false")} />
                    <Label htmlFor={id} className={inline ? "text-xs font-semibold" : undefined}>
                        {field.label}
                    </Label>
                </div>
            );
        case "select":
            return (
                <div className={wrap}>
                    {label}
                    <Select value={value} onValueChange={onValue}>
                        <SelectTrigger id={id} className={inline ? "w-auto min-w-28 max-w-64" : "w-full"}>
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            {field.options?.map((o) => (
                                <SelectItem key={o.value} value={o.value}>
                                    {o.label}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
            );
        case "textarea":
            return (
                <div className="flex flex-1 flex-col border-b border-border last:border-b-0">
                    <PaneHeader>
                        <Label htmlFor={id} className="text-sm font-bold">
                            {field.label}
                        </Label>
                        <Button variant="outline" size="xs" onClick={() => onValue("")} disabled={!value}>
                            Clear
                        </Button>
                    </PaneHeader>
                    <Textarea
                        id={id}
                        value={value}
                        placeholder={field.placeholder}
                        onChange={(e) => onValue(e.target.value)}
                        spellCheck={false}
                        className="max-h-[70vh] min-h-40 flex-1 rounded-none border-0 bg-transparent px-4 py-3 font-mono text-xs leading-relaxed focus-visible:ring-2 focus-visible:ring-inset md:text-xs lg:min-h-96"
                    />
                    <p className="border-t border-border bg-surface-alt px-4 py-1.5 font-mono text-xs text-muted-foreground">
                        {value.length.toLocaleString()} chars
                    </p>
                </div>
            );
        case "file":
            return (
                <div className="flex flex-col border-b border-border last:border-b-0">
                    <PaneHeader>
                        <Label htmlFor={id} className="text-sm font-bold">
                            {field.label}
                        </Label>
                        {file && <span className="font-mono text-xs text-muted-foreground">{file.size.toLocaleString()} bytes loaded locally</span>}
                    </PaneHeader>
                    <div className="p-4">
                        <Input id={id} type="file" accept={field.accept} onChange={(e) => onFile(e.target.files?.[0])} />
                    </div>
                </div>
            );
        default:
            return (
                <div className={wrap}>
                    {label}
                    <Input
                        id={id}
                        type={field.kind}
                        value={value}
                        placeholder={field.placeholder}
                        onChange={(e) => onValue(e.target.value)}
                        autoComplete={field.kind === "password" ? "new-password" : "off"}
                        spellCheck={false}
                        className={cn(
                            field.kind === "password" && "font-mono",
                            inline && (field.kind === "number" ? "w-24" : "w-44 sm:w-56"),
                        )}
                    />
                </div>
            );
    }
}
