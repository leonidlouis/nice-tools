"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Check, Copy, Download, RefreshCw } from "lucide-react";
import type { ToolField } from "@/lib/tool-action-types";
import { RERUN_LABELS, resultView, type ResultView } from "@/lib/result-view";
import { useCopy, useToolAction, type ActionProps } from "@/components/use-tool-action";
import { onChassisButton, stageBar } from "@/components/workbench";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { sendEvent } from "@/lib/analytics";
import { cn } from "@/lib/utils";

type Values = Record<string, string>;
type Change = (patch: Values) => void;

/**
 * Screen for tools with only small fields. The answer is large and updates while typing; on
 * phones it comes first and stays in view above the inputs.
 */
export function CalculatorWorkspace(props: ActionProps) {
    const { slug, fields } = props;
    const { values, output, error, touched, change, reset, run, download } = useToolAction(props);
    const { copied, copy } = useCopy();
    const [showMore, setShowMore] = useState(false);
    const reported = useRef(false);
    const view = output && resultView(slug, output);
    const rerunLabel = RERUN_LABELS[slug];

    useEffect(() => {
        if (!touched || !output || reported.current) return;
        reported.current = true;
        sendEvent("tool_run");
    }, [touched, output]);

    const main = fields.filter((f) => !f.advanced);
    const advanced = fields.filter((f) => f.advanced);
    const control = (field: ToolField) => <CalculatorField key={field.name} field={field} values={values} onChange={change} />;
    const isText = Boolean(output && !view);
    const hasDetails = Boolean(view && (view.rows.length || view.notes.length || view.rest || output?.summary));

    return (
        <form
            noValidate
            autoComplete="off"
            className="flex flex-col gap-4 lg:grid lg:grid-cols-2 lg:grid-rows-[auto_1fr] lg:gap-y-0"
            onSubmit={(e) => {
                e.preventDefault();
                void run();
            }}
        >
            <section
                aria-label="Inputs"
                className="order-2 min-w-0 rounded-lg border-[1.5px] border-frame bg-card shadow-plate lg:order-none lg:col-start-1 lg:self-start lg:row-span-2 lg:row-start-1"
            >
                <div className="flex min-h-12 items-center justify-between gap-2 rounded-t-[inherit] border-b border-border bg-muted px-4 py-2">
                    <h2 className="text-sm font-bold">Inputs</h2>
                    <div className="flex gap-2">
                        {touched && (
                            <Button variant="ghost" size="sm" onClick={reset}>
                                Reset
                            </Button>
                        )}
                        {rerunLabel && (
                            <Button type="submit" size="sm">
                                <RefreshCw />
                                {rerunLabel}
                            </Button>
                        )}
                    </div>
                </div>
                <div className="space-y-4 p-4 sm:p-5">
                    {slug === "proportion-calculator" ? (
                        <ProportionFields fields={fields} values={values} onChange={change} />
                    ) : (
                        <div className="grid grid-cols-2 items-end gap-x-3 gap-y-4 sm:gap-x-4">{main.map(control)}</div>
                    )}
                    {advanced.length > 0 && (
                        <>
                            <Button variant="link" className="h-auto p-0" aria-expanded={showMore} onClick={() => setShowMore(!showMore)}>
                                {showMore ? "Fewer options" : "More options"}
                            </Button>
                            {showMore && <div className="grid grid-cols-2 items-end gap-x-3 gap-y-4 sm:gap-x-4">{advanced.map(control)}</div>}
                        </>
                    )}
                </div>
            </section>

            {isText ? (
                <section
                    aria-label="Result"
                    className="order-3 flex min-w-0 flex-col overflow-hidden rounded-lg border-[1.5px] border-frame bg-chassis text-on-chassis shadow-plate lg:order-none lg:col-start-2 lg:row-span-2 lg:row-start-1"
                >
                    <div className={stageBar}>
                        <h2 className="text-sm font-bold">Result</h2>
                        <div className="flex gap-2">
                            <CopyButton label="Copy" done={copied === "all"} onClick={() => void copy(output!.text, "all")} />
                            <Button variant="outline" size="sm" className={onChassisButton} onClick={download}>
                                <Download />
                                Download{output?.extension ? ` .${output.extension}` : ""}
                            </Button>
                        </div>
                    </div>
                    <pre tabIndex={0} className={cn(resultText, "max-h-[70vh] min-h-40 flex-1")}>{output!.text}</pre>
                    {output?.summary && <p className="border-t border-chassis-border px-4 py-2 text-xs text-on-chassis-muted">{output.summary}</p>}
                </section>
            ) : (
                <>
                    <section
                        aria-label="Answer"
                        className={cn(
                            "sticky top-15 z-20 order-1 flex min-h-26 min-w-0 items-center gap-3 rounded-lg border-[1.5px] border-frame bg-chassis px-4 py-4 text-on-chassis shadow-plate sm:px-6 lg:static lg:order-none lg:col-start-2 lg:row-start-1 lg:min-h-40",
                            hasDetails ? "lg:rounded-b-none lg:border-b-0" : "lg:row-span-2 lg:self-start",
                        )}
                    >
                        <div role="status" className="min-w-0 flex-1">
                            {view ? (
                                <Answer view={view} />
                            ) : (
                                <p className="text-sm font-semibold text-on-chassis-muted">
                                    {error ? (touched ? sentence(error) : "Fill in the boxes to see the answer.") : "Working it out…"}
                                </p>
                            )}
                        </div>
                        {view && (
                            <CopyButton label="Copy" done={copied === "answer"} onClick={() => void copy(view.answer.value, "answer")} />
                        )}
                    </section>
                    {view && hasDetails && (
                        <section
                            aria-label="Details"
                            className="order-3 min-w-0 overflow-hidden rounded-lg border-[1.5px] border-frame bg-chassis text-on-chassis shadow-plate lg:order-none lg:col-start-2 lg:row-start-2 lg:self-start lg:rounded-t-none"
                        >
                            {view.rows.length > 0 && (
                                <dl className="border-chassis-border lg:border-t">
                                    {view.rows.map((row, index) => (
                                        <div
                                            key={index}
                                            className="flex min-h-11 items-center gap-3 border-b border-chassis-border py-1.5 pr-2 pl-4 last:border-b-0 sm:pl-6"
                                        >
                                            <dt className={cn("text-xs text-on-chassis-muted", !row.label && "sr-only")}>{row.label ?? "Also"}</dt>
                                            <dd className={cn("min-w-0 flex-1 text-sm font-semibold wrap-anywhere", row.label && "text-right")}>{row.value}</dd>
                                            <Button
                                                variant="ghost"
                                                size="icon-sm"
                                                aria-label={`Copy ${row.label ?? row.value}`}
                                                className="dark text-on-chassis-muted"
                                                onClick={() => void copy(row.value, `row-${index}`)}
                                            >
                                                {copied === `row-${index}` ? <Check /> : <Copy />}
                                            </Button>
                                        </div>
                                    ))}
                                </dl>
                            )}
                            {(view.notes.length > 0 || output?.summary) && (
                                <div className="space-y-1.5 border-t border-chassis-border px-4 py-3 text-xs text-on-chassis-muted sm:px-6">
                                    {output?.summary && <p>{output.summary}</p>}
                                    {view.notes.map((note) => (
                                        <p key={note}>{note}</p>
                                    ))}
                                </div>
                            )}
                            {view.rest && <pre tabIndex={0} className={cn(resultText, "max-h-96 border-t border-chassis-border sm:px-6")}>{view.rest}</pre>}
                            {(view.rows.length > 1 || view.rest) && (
                                <div className="flex justify-end gap-2 border-t border-chassis-border bg-chassis-2 px-4 py-2">
                                    <CopyButton label="Copy all" done={copied === "all"} onClick={() => void copy(output!.text, "all")} />
                                    {view.rest && (
                                        <Button variant="outline" size="sm" className={onChassisButton} onClick={download}>
                                            <Download />
                                            Download
                                        </Button>
                                    )}
                                </div>
                            )}
                        </section>
                    )}
                </>
            )}
        </form>
    );
}

const resultText =
    "overflow-auto px-4 py-3 font-mono text-xs leading-relaxed whitespace-pre-wrap wrap-anywhere outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";

const sentence = (message: string) => message.charAt(0).toUpperCase() + message.slice(1);

function Answer({ view: { answer } }: { view: ResultView }) {
    const { length } = answer.value;
    const size =
        length <= 12
            ? "text-4xl sm:text-5xl"
            : length <= 24
              ? "text-2xl sm:text-4xl"
              : length <= 48
                ? "text-lg sm:text-2xl"
                : length <= 120
                  ? "text-base sm:text-lg"
                  : "text-sm";
    return (
        <>
            {answer.label && <p className="mb-1 text-sm font-semibold text-on-chassis-muted">{answer.label.length === 1 ? `${answer.label} =` : answer.label}</p>}
            <p className={cn("max-h-40 overflow-auto font-heading leading-tight font-extrabold tracking-[-0.02em] tabular-nums wrap-anywhere", size)}>{answer.value}</p>
        </>
    );
}

function CopyButton({ label, done, onClick }: { label: string; done: boolean; onClick: () => void }) {
    return (
        <Button variant="outline" size="sm" onClick={onClick} className={onChassisButton}>
            {done ? <Check /> : <Copy />}
            {done ? "Copied" : label}
        </Button>
    );
}

const numberInput = {
    type: "number",
    step: "any",
    autoComplete: "off",
    // Typing replaces the example number instead of adding to it.
    onFocus: (e: React.FocusEvent<HTMLInputElement>) => e.currentTarget.select(),
} as const;

/** Few enough short choices to show as buttons rather than behind a menu. */
const isSegmented = (options: NonNullable<ToolField["options"]>) =>
    options.length <= 3 && options.reduce((total, o) => total + o.label.length, 0) <= 28;

function CalculatorField({ field, values, onChange }: { field: ToolField; values: Values; onChange: Change }) {
    const id = useId();
    const value = values[field.name] ?? "";
    const set = (next: string) => onChange({ [field.name]: next });
    const label = (
        <Label id={`${id}-label`} htmlFor={id}>
            {field.label}
        </Label>
    );

    switch (field.kind) {
        case "presets":
            return (
                <div role="group" aria-label={field.label} className="col-span-2 flex flex-wrap gap-2">
                    {field.presets?.map((preset) => (
                        <Button
                            key={preset.label}
                            variant="outline"
                            size="sm"
                            aria-pressed={Object.entries(preset.values).every(([name, v]) => values[name] === v)}
                            className="aria-pressed:bg-foreground aria-pressed:text-background"
                            onClick={() => onChange(preset.values)}
                        >
                            {preset.label}
                        </Button>
                    ))}
                </div>
            );
        case "checkbox":
            return (
                <div className="col-span-2 flex min-h-11 items-center gap-2.5 sm:col-span-1">
                    <Checkbox id={id} checked={value === "true"} onCheckedChange={(c) => set(c === true ? "true" : "false")} />
                    {label}
                </div>
            );
        case "select": {
            const segmented = isSegmented(field.options ?? []);
            return (
                <div className={cn("col-span-2 flex flex-col gap-1.5", !segmented && "sm:col-span-1")}>
                    {label}
                    {segmented ? (
                        <ToggleGroup
                            id={id}
                            type="single"
                            variant="outline"
                            spacing={0}
                            value={value}
                            onValueChange={(v) => v && set(v)}
                            aria-labelledby={`${id}-label`}
                            className="w-full"
                        >
                            {field.options?.map((o) => (
                                <ToggleGroupItem key={o.value} value={o.value} className="h-11 flex-1">
                                    {o.label}
                                </ToggleGroupItem>
                            ))}
                        </ToggleGroup>
                    ) : (
                        <Select value={value} onValueChange={set}>
                            <SelectTrigger id={id} className="w-full data-[size=default]:h-11">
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
                    )}
                </div>
            );
        }
        case "number": {
            const unit = field.variants?.options[values[field.variants.by]]?.unit ?? field.unit;
            return (
                <div className="flex min-w-0 flex-col gap-1.5">
                    {label}
                    <div className="relative">
                        <Input
                            {...numberInput}
                            id={id}
                            value={value}
                            placeholder={field.placeholder}
                            aria-describedby={unit && `${id}-unit`}
                            onChange={(e) => set(e.target.value)}
                            className={cn(bigInput, unit && (unit.length > 2 ? "pr-16" : "pr-10"))}
                        />
                        {unit && (
                            <span id={`${id}-unit`} className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted-foreground">
                                {unit}
                            </span>
                        )}
                    </div>
                </div>
            );
        }
        default:
            return (
                <div className="col-span-2 flex min-w-0 flex-col gap-1.5 sm:col-span-1">
                    {label}
                    <Input
                        id={id}
                        type={field.kind}
                        value={value}
                        placeholder={field.placeholder}
                        autoComplete={field.kind === "password" ? "new-password" : "off"}
                        spellCheck={false}
                        onChange={(e) => set(e.target.value)}
                        className={bigInput}
                    />
                </div>
            );
    }
}

/** Hides the number spinner, which would sit under the unit. */
const bigInput = "h-11 px-3 text-base [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none";

/** The four numbers laid out as the two fractions they are: a/b = c/d. */
function ProportionFields({ fields, values, onChange }: { fields: readonly ToolField[]; values: Values; onChange: Change }) {
    const box = (field: ToolField) => (
        <Input
            {...numberInput}
            key={field.name}
            aria-label={field.label}
            value={values[field.name] ?? ""}
            placeholder="x"
            onChange={(e) => onChange({ [field.name]: e.target.value })}
            className={cn(
                bigInput,
                "h-14 text-center text-xl pointer-coarse:text-xl font-bold tabular-nums placeholder:font-bold placeholder:text-accent-text",
                !values[field.name]?.trim() && "border-dashed border-accent-text bg-surface-alt",
            )}
        />
    );
    const fraction = (top: ToolField, bottom: ToolField) => (
        <div className="min-w-0 flex-1 space-y-2.5">
            {box(top)}
            <div aria-hidden className="h-[2.5px] rounded-full bg-foreground" />
            {box(bottom)}
        </div>
    );
    const [a, b, c, d] = fields;
    return (
        <>
            <div className="mx-auto flex max-w-sm items-center gap-4">
                {fraction(a, b)}
                <span aria-hidden className="font-heading text-3xl font-bold">
                    =
                </span>
                {fraction(c, d)}
            </div>
            <p className="text-center text-sm text-balance text-muted-foreground">Leave one box empty to solve for it. Fill all four to check they are equal.</p>
        </>
    );
}
