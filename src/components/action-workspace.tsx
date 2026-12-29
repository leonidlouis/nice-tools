"use client";

import { useId, useRef } from "react";
import { Check, Copy, Download, Loader2, Play } from "lucide-react";
import type { ToolField } from "@/lib/tool-action-types";
import { CalculatorWorkspace } from "@/components/calculator-workspace";
import { useCopy, useToolAction, type ActionProps } from "@/components/use-tool-action";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { sendEvent } from "@/lib/analytics";
import { cn } from "@/lib/utils";

/**
 * Screen for single-step tools. Tools with a text box or file get an input pane beside an
 * output pane; tools with only small fields get the calculator screen.
 */
export function ActionWorkspace(props: ActionProps) {
    if (props.fields.length === 0) {
        return (
            <Alert variant="destructive">
                <AlertDescription>This tool is unavailable right now.</AlertDescription>
            </Alert>
        );
    }
    return props.fields.some(isBig) ? <TextActionWorkspace {...props} /> : <CalculatorWorkspace {...props} />;
}

function TextActionWorkspace(props: ActionProps) {
    const { values, files, output, error, pending, touched, setTouched, change, setFile, run, download } = useToolAction(props);
    const { copied, copy } = useCopy();
    const errorRef = useRef<HTMLDivElement>(null);

    const submit = async () => {
        setTouched(true);
        const succeeded = await run();
        if (succeeded) sendEvent("tool_run");
        else if (succeeded === false) requestAnimationFrame(() => errorRef.current?.focus());
    };

    // Big inputs (text areas, files) go in the input pane and small settings in the strip.
    const paneFields = props.fields.filter(isBig);
    const stripFields = props.fields.filter((f) => !isBig(f));
    const showError = Boolean(error && touched);
    const status = pending ? "Running…" : showError ? "Error" : output ? "Ready" : "";

    const control = (field: ToolField) => (
        <FieldControl
            key={field.name}
            field={field}
            value={values[field.name] ?? ""}
            file={files[field.name]}
            onValue={(v) => change({ [field.name]: v })}
            onFile={(f) => setFile(field.name, f)}
        />
    );

    return (
        <form
            className="flex flex-col gap-4"
            autoComplete="off"
            onSubmit={(e) => {
                e.preventDefault();
                void submit();
            }}
            onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                    e.preventDefault();
                    void submit();
                }
            }}
        >
            <div className="flex flex-wrap items-center gap-x-5 gap-y-3 rounded-lg border-[1.5px] border-frame bg-card px-4 py-3 shadow-plate">
                {stripFields.map(control)}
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
                    {paneFields.map(control)}
                </section>

                <section
                    aria-label="Result"
                    className="flex min-w-0 flex-col overflow-hidden rounded-lg border-[1.5px] border-frame bg-chassis text-on-chassis shadow-plate"
                >
                    <div className="flex min-h-12 items-center justify-between gap-2 border-b border-chassis-border bg-chassis-2 px-4 py-2">
                        <h2 className="text-sm font-bold">Result</h2>
                        <div className="flex gap-2">
                            <Button variant="outline" size="sm" onClick={() => output && void copy(output.text, "output")} disabled={!output} className={onChassisButton}>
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
                                className="max-h-[70vh] min-h-64 flex-1 resize-none rounded-none border-0 bg-transparent px-4 py-3 font-mono text-xs leading-relaxed text-on-chassis pointer-coarse:text-xs placeholder:text-on-chassis-muted focus-visible:ring-2 focus-visible:ring-inset lg:min-h-96"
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

/** Light plates on the dark stage; disabled ones sink into it instead of turning grey-on-grey. */
const onChassisButton =
    "text-foreground disabled:border-chassis-border disabled:bg-chassis-2 disabled:text-on-chassis-muted disabled:opacity-100 disabled:shadow-none";

const isBig = (f: ToolField) => f.kind === "textarea" || f.kind === "file";

function PaneHeader({ children }: { children: React.ReactNode }) {
    return (
        <div className="flex min-h-12 items-center justify-between gap-2 border-b border-border bg-muted px-4 py-2">{children}</div>
    );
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
    const label = (
        <Label htmlFor={id} className="text-xs font-semibold">
            {field.label}
        </Label>
    );

    switch (field.kind) {
        case "checkbox":
            return (
                <div className="flex items-center gap-2">
                    <Checkbox id={id} checked={value === "true"} onCheckedChange={(c) => onValue(c === true ? "true" : "false")} />
                    {label}
                </div>
            );
        case "select":
            return (
                <div className="flex items-center gap-2">
                    {label}
                    <Select value={value} onValueChange={onValue}>
                        <SelectTrigger id={id} className="w-auto min-w-28 max-w-64">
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
                        className="max-h-[70vh] min-h-40 flex-1 rounded-none border-0 bg-transparent px-4 py-3 font-mono text-xs leading-relaxed focus-visible:ring-2 focus-visible:ring-inset lg:min-h-96"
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
                <div className="flex items-center gap-2">
                    {label}
                    <Input
                        id={id}
                        type={field.kind}
                        value={value}
                        placeholder={field.placeholder}
                        onChange={(e) => onValue(e.target.value)}
                        autoComplete={field.kind === "password" ? "new-password" : "off"}
                        spellCheck={false}
                        step={field.kind === "number" ? "any" : undefined}
                        className={cn(field.kind === "password" && "font-mono", field.kind === "number" ? "w-24" : "w-44 sm:w-56")}
                    />
                </div>
            );
    }
}
