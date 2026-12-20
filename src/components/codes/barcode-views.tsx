"use client";

import { useId, useState } from "react";
import { ErrorNote } from "@/components/files/shared";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { makeBarcode, normalizeBarcode, type BarcodeFormat } from "@/lib/code-tools";
import { Check, CodePreview, useGenerated } from "./shared";
import { panel } from "@/components/workbench";

const FORMATS: Record<BarcodeFormat, { label: string; example: string; hint: string }> = {
    CODE128: { label: "Code 128", example: "NICE-TOOLS-128", hint: "Printable ASCII, up to 80 characters." },
    CODE39: { label: "Code 39", example: "PART-42", hint: "A–Z, 0–9, space and . $ % + / -. Lowercase is uppercased." },
    EAN13: { label: "EAN-13", example: "400638133393", hint: "12 digits, or 13 with the check digit." },
    EAN8: { label: "EAN-8", example: "9638507", hint: "7 digits, or 8 with the check digit." },
    UPC: { label: "UPC-A", example: "03600029145", hint: "11 digits, or 12 with the check digit." },
    ITF: { label: "ITF", example: "1234567890", hint: "An even number of digits." },
};

// Inputs are encoded as `format:value` so one stable generator serves every format.
async function render(key: string) {
    const split = key.indexOf(":");
    return makeBarcode(key.slice(0, split) as BarcodeFormat, key.slice(split + 1));
}

function BarcodeTool({ formats }: { formats: BarcodeFormat[] }) {
    const id = useId();
    const [format, setFormat] = useState(formats[0]);
    const [input, setInput] = useState(FORMATS[formats[0]].example);

    let checked: ReturnType<typeof normalizeBarcode> | null = null;
    let inputError = "";
    try {
        checked = normalizeBarcode(format, input);
    } catch (cause) {
        inputError = cause instanceof Error ? cause.message : "Check the barcode content.";
    }
    const { value, shown, error, busy } = useGenerated(checked ? `${format}:${input}` : null, render);
    const retail = format === "EAN13" || format === "EAN8" || format === "UPC";

    function choose(next: string) {
        if (!next) return;
        const nextFormat = next as BarcodeFormat;
        setFormat(nextFormat);
        setInput(FORMATS[nextFormat].example);
    }

    return (
        <div className="grid min-w-0 items-start gap-6 lg:grid-cols-2">
            <div className={`flex flex-col gap-3 ${panel}`}>
                {formats.length > 1 && (
                    <div className="flex flex-col gap-1.5">
                        <span className="text-xs font-medium">Format</span>
                        <ToggleGroup type="single" variant="outline" value={format} onValueChange={choose} aria-label="Barcode format" className="flex-wrap">
                            {formats.map((option) => <ToggleGroupItem key={option} value={option}>{FORMATS[option].label}</ToggleGroupItem>)}
                        </ToggleGroup>
                    </div>
                )}
                <div className="flex flex-col gap-1.5">
                    <Label htmlFor={`${id}-value`}>{retail ? "Digits" : "Content"}</Label>
                    <Input
                        id={`${id}-value`}
                        value={input}
                        onChange={(event) => setInput(event.target.value)}
                        inputMode={retail || format === "ITF" ? "numeric" : "text"}
                        className="font-mono"
                        spellCheck={false}
                        aria-invalid={Boolean(inputError) || undefined}
                        aria-describedby={`${id}-hint`}
                    />
                    <p id={`${id}-hint`} className="text-xs text-muted-foreground">{FORMATS[format].hint}</p>
                </div>
                {checked && (
                    <Check ok>
                        {checked.checkDigit === null
                            ? <>Encodes <code className="font-mono">{checked.value}</code>.</>
                            : <>Check digit <strong>{checked.checkDigit}</strong> {input.trim().length === checked.value.length ? "is correct" : "was added"} · full code <code className="font-mono">{checked.value}</code>.</>}
                    </Check>
                )}
            </div>
            <CodePreview images={checked ? value : undefined} shown={checked ? shown : undefined} alt={`${FORMATS[format].label} barcode`} filename={`${format.toLowerCase()}-${checked?.value.replace(/[^\w-]+/g, "_") ?? "barcode"}`} busy={busy}>
                <ErrorNote message={input ? inputError || error : ""} />
            </CodePreview>
        </div>
    );
}

export function BarcodeGenerator() {
    return <BarcodeTool formats={["CODE128", "CODE39", "EAN13", "EAN8", "UPC", "ITF"]} />;
}

export function EanBarcode() {
    return <BarcodeTool formats={["EAN13", "EAN8"]} />;
}

export function UpcBarcode() {
    return <BarcodeTool formats={["UPC"]} />;
}
