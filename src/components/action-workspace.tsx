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

    return (
        <div
            className="grid gap-6 lg:grid-cols-2"
            onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                    e.preventDefault();
                    setTouched(true);
                    void run(true);
                }
            }}
        >
            <form
                className="flex flex-col gap-4"
                autoComplete="off"
                onSubmit={(e) => {
                    e.preventDefault();
                    setTouched(true);
                    void run(true);
                }}
            >
                {fields.map((field) => (
                    <FieldControl
                        key={field.name}
                        field={field}
                        value={values[field.name] ?? ""}
                        file={files[field.name]}
                        onValue={(v) => setValue(field.name, v)}
                        onFile={(f) => setFile(field.name, f)}
                    />
                ))}
                <div className="flex items-center gap-3">
                    <Button type="submit" disabled={pending}>
                        {pending ? <Loader2 className="animate-spin" /> : <Play />}
                        Run
                    </Button>
                    <span className="hidden text-xs text-muted-foreground sm:inline">
                        Updates as you type · <Kbd>⌘</Kbd> <Kbd>Enter</Kbd> to rerun
                    </span>
                </div>
            </form>

            <section aria-label="Result" className="flex min-w-0 flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold">Result</h2>
                    <div className="flex gap-1">
                        <Button variant="outline" size="sm" onClick={copy} disabled={!output}>
                            {copied ? <Check /> : <Copy />}
                            {copied ? "Copied" : "Copy"}
                        </Button>
                        <Button variant="outline" size="sm" onClick={download} disabled={!output}>
                            <Download />
                            Download
                        </Button>
                    </div>
                </div>
                <p aria-live="polite" className="text-xs text-muted-foreground empty:sr-only">
                    {output?.summary ?? ""}
                </p>
                {error && touched ? (
                    <div ref={errorRef} tabIndex={-1} className="outline-none">
                        <Alert variant="destructive" role="alert">
                            <AlertDescription>{error}</AlertDescription>
                        </Alert>
                    </div>
                ) : (
                    <Textarea
                        readOnly
                        aria-label="Output"
                        value={output?.text ?? ""}
                        placeholder="Output appears here."
                        className="min-h-64 flex-1 font-mono text-xs lg:min-h-96"
                    />
                )}
            </section>
        </div>
    );
}

function initialValue(field: ToolField) {
    if (field.initial !== undefined) return field.initial;
    if (field.kind === "checkbox") return "false";
    if (field.kind === "select") return field.options?.[0]?.value ?? "";
    return "";
}

function FieldControl({
    field,
    value,
    file,
    onValue,
    onFile,
}: {
    field: ToolField;
    value: string;
    file?: File;
    onValue: (value: string) => void;
    onFile: (file: File | undefined) => void;
}) {
    const id = useId();

    switch (field.kind) {
        case "checkbox":
            return (
                <div className="flex items-center gap-2">
                    <Checkbox id={id} checked={value === "true"} onCheckedChange={(c) => onValue(c === true ? "true" : "false")} />
                    <Label htmlFor={id}>{field.label}</Label>
                </div>
            );
        case "select":
            return (
                <div className="flex flex-col gap-1.5">
                    <Label htmlFor={id}>{field.label}</Label>
                    <Select value={value} onValueChange={onValue}>
                        <SelectTrigger id={id} className="w-full sm:w-64">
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
                <div className="flex flex-col gap-1.5">
                    <Label htmlFor={id}>{field.label}</Label>
                    <Textarea
                        id={id}
                        value={value}
                        placeholder={field.placeholder}
                        onChange={(e) => onValue(e.target.value)}
                        spellCheck={false}
                        className="min-h-40 font-mono text-xs"
                    />
                </div>
            );
        case "file":
            return (
                <div className="flex flex-col gap-1.5">
                    <Label htmlFor={id}>{field.label}</Label>
                    <Input id={id} type="file" accept={field.accept} onChange={(e) => onFile(e.target.files?.[0])} />
                    {file && <span className="text-xs text-muted-foreground">{file.size.toLocaleString()} bytes loaded locally</span>}
                </div>
            );
        default:
            return (
                <div className="flex flex-col gap-1.5">
                    <Label htmlFor={id}>{field.label}</Label>
                    <Input
                        id={id}
                        type={field.kind}
                        value={value}
                        placeholder={field.placeholder}
                        onChange={(e) => onValue(e.target.value)}
                        autoComplete={field.kind === "password" ? "new-password" : "off"}
                        spellCheck={false}
                        className={field.kind === "password" ? "font-mono" : undefined}
                    />
                </div>
            );
    }
}
