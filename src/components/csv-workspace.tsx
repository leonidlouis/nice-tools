"use client";

import { useDeferredValue, useId, useMemo, useRef, useState } from "react";
import { Copy, Download } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { chartCsv, csvCharacterLimit, delimiterNames, exportCsv, headerIssues, parseCsv, studioCsv, tableSize, type CsvTable } from "@/lib/csv-table";
import { downloadBlob } from "@/lib/download";
import { useToolFile } from "@/lib/tool-file-input";
import { onChassisButton, panel, stage, stageBar } from "@/components/workbench";

const example = 'Product,Units,Region\n"Cold brew, 250 ml",12,North\nOolong,8,West\nEspresso,19,South';
const tableRowLimit = 40;
const tableColumnLimit = 20;
const barLimit = 30;

type Option = { value: string; label: string };
type ParsedCsv = { kind: "empty" } | { kind: "table"; table: CsvTable } | { kind: "error"; message: string };

function selectOptions(labels: string[]): Option[] {
    return labels.map((label) => ({ value: label, label }));
}

function currentColumn(value: string, table: CsvTable, fallback: string) {
    return Number(value) <= table.headers.length ? value : fallback;
}

function Choice({ label, value, options, onChange }: {
    label: string;
    value: string;
    options: Option[];
    onChange: (value: string) => void;
}) {
    const id = useId();

    return (
        <div className="flex min-w-0 flex-col gap-1.5">
            <Label htmlFor={id}>{label}</Label>
            <Select value={value} onValueChange={onChange}>
                <SelectTrigger id={id} className="w-full">
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    {options.map((option) => (
                        <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
                    ))}
                </SelectContent>
            </Select>
        </div>
    );
}

function Toggle({ label, checked, onChange }: {
    label: string;
    checked: boolean;
    onChange: (checked: boolean) => void;
}) {
    const id = useId();

    return (
        <div className="flex items-center gap-2">
            <Checkbox id={id} checked={checked} onCheckedChange={(value) => onChange(value === true)} />
            <Label htmlFor={id}>{label}</Label>
        </div>
    );
}

export function CsvWorkspace({ slug }: { slug: string }) {
    const chartMode = slug === "csv-chart";
    const id = useId();
    const readId = useRef(0);
    const fileInput = useRef<HTMLInputElement>(null);
    const [input, setInput] = useState("");
    const [values, setValues] = useState({
        delimiter: "Auto",
        hasHeader: "true",
        operation: "Preview",
        column: "1",
        direction: "Ascending",
        filterColumn: "1",
        filter: "",
        labelColumn: "1",
        valueColumn: "auto",
        safeExport: "true",
    });
    const [fileError, setFileError] = useState("");
    const [copyStatus, setCopyStatus] = useState("");
    const source = useDeferredValue(input);
    const allowShortRows = !chartMode && values.operation === "Clean";
    const hasHeader = values.hasHeader === "true";

    const parsed = useMemo<ParsedCsv>(() => {
        if (!source.trim()) return { kind: "empty" };
        try {
            return { kind: "table", table: parseCsv(source, { delimiterName: values.delimiter, hasHeader, allowShortRows }) };
        } catch (error) {
            return { kind: "error", message: error instanceof Error ? error.message : "The CSV could not be read." };
        }
    }, [source, values.delimiter, hasHeader, allowShortRows]);

    const displayValues = useMemo(() => parsed.kind === "table" ? {
        ...values,
        column: currentColumn(values.column, parsed.table, "1"),
        filterColumn: currentColumn(values.filterColumn, parsed.table, "1"),
        labelColumn: currentColumn(values.labelColumn, parsed.table, "1"),
        valueColumn: currentColumn(values.valueColumn, parsed.table, "auto"),
    } : values, [parsed, values]);

    const result = useMemo(() => {
        if (parsed.kind !== "table") return null;
        const { table } = parsed;
        const { labelColumn, valueColumn, safeExport } = displayValues;
        try {
            if (chartMode) {
                const chart = chartCsv(table, labelColumn, valueColumn === "auto" ? undefined : valueColumn);
                return { table, chart };
            }
            const transformed = studioCsv(table, displayValues);
            return {
                table: transformed.table,
                output: exportCsv(transformed.table, { safeExport: safeExport === "true", summary: transformed.summary }),
            };
        } catch (error) {
            return { table, message: error instanceof Error ? error.message : "The CSV could not be processed." };
        }
    }, [parsed, chartMode, displayValues]);

    const columnOptions = parsed.kind === "table"
        ? parsed.table.headers.map((header, index) => ({
            value: String(index + 1),
            label: `${index + 1}. ${header.trim() || "Empty header"}`,
        }))
        : [];
    const current = input === source;
    const error = fileError || (parsed.kind === "error" ? parsed.message : result?.message);
    const headers = result?.table.headers;
    const issues = current && headers ? headerIssues(headers) : [];
    const output = current ? result?.output : undefined;

    function setValue(key: keyof typeof values, value: string) {
        setCopyStatus("");
        setValues((previous) => ({ ...previous, [key]: value }));
    }

    function edit(value: string) {
        readId.current++;
        if (fileInput.current) fileInput.current.value = "";
        setFileError("");
        setCopyStatus("");
        setInput(value);
    }

    async function readFile(file: File | undefined) {
        const read = ++readId.current;
        if (!file) return;
        setFileError("");
        if (file.size > 4 * csvCharacterLimit) {
            setFileError("Choose a CSV file under 8 MB.");
            return;
        }
        try {
            const text = await file.text();
            if (read === readId.current) {
                setInput(text);
                setCopyStatus("");
            }
        } catch {
            if (read === readId.current) setFileError("The file could not be read.");
        }
    }

    useToolFile(file => void readFile(file));

    async function copy() {
        if (!output) return;
        try {
            await navigator.clipboard.writeText(output.text);
            setCopyStatus("Copied");
        } catch {
            setCopyStatus("Could not copy. Use Download to save the CSV.");
        }
    }

    return (
        <div className="grid min-w-0 items-start gap-6 lg:grid-cols-2">
            <div className={`flex min-w-0 flex-col gap-4 ${panel}`}>
                <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between gap-2">
                        <Label htmlFor={`${id}-data`}>CSV data</Label>
                        <Button type="button" variant="ghost" size="sm" onClick={() => edit(example)}>Load example</Button>
                    </div>
                    <Textarea
                        id={`${id}-data`}
                        value={input}
                        onChange={(event) => edit(event.target.value)}
                        placeholder="Paste CSV here"
                        spellCheck={false}
                        className="min-h-56 font-mono text-xs"
                    />
                </div>
                <div className="flex flex-col gap-1.5">
                    <Label htmlFor={`${id}-file`}>CSV or TSV file</Label>
                    <Input
                        ref={fileInput}
                        id={`${id}-file`}
                        type="file"
                        accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain"
                        onChange={(event) => void readFile(event.target.files?.[0])}
                    />
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                    <Choice label="Input delimiter" value={values.delimiter} options={selectOptions(["Auto", ...delimiterNames])} onChange={(value) => setValue("delimiter", value)} />
                    {!chartMode && (
                        <Choice label="Operation" value={values.operation} options={selectOptions(["Preview", "Clean", "Sort & filter"])} onChange={(value) => setValue("operation", value)} />
                    )}
                </div>
                <Toggle label="First row contains headers" checked={hasHeader} onChange={(value) => setValue("hasHeader", String(value))} />
                {!chartMode && (
                    <Toggle label="Protect formula-like fields for spreadsheets" checked={values.safeExport === "true"} onChange={(value) => setValue("safeExport", String(value))} />
                )}
                {chartMode && columnOptions.length > 0 && (
                    <div className="grid gap-3 sm:grid-cols-2">
                        <Choice label="Label column" value={displayValues.labelColumn} options={columnOptions} onChange={(value) => setValue("labelColumn", value)} />
                        <Choice
                            label="Value column"
                            value={displayValues.valueColumn}
                            options={[{ value: "auto", label: "Auto-detect numbers" }, ...columnOptions]}
                            onChange={(value) => setValue("valueColumn", value)}
                        />
                    </div>
                )}
                {!chartMode && values.operation === "Sort & filter" && columnOptions.length > 0 && (
                    <div className="grid gap-3 sm:grid-cols-2">
                        <Choice label="Sort column" value={displayValues.column} options={columnOptions} onChange={(value) => setValue("column", value)} />
                        <Choice label="Sort direction" value={values.direction} options={selectOptions(["Ascending", "Descending"])} onChange={(value) => setValue("direction", value)} />
                        <Choice label="Filter column" value={displayValues.filterColumn} options={columnOptions} onChange={(value) => setValue("filterColumn", value)} />
                        <div className="flex min-w-0 flex-col gap-1.5">
                            <Label htmlFor={`${id}-filter`}>Keep rows containing</Label>
                            <Input id={`${id}-filter`} value={values.filter} onChange={(event) => setValue("filter", event.target.value)} />
                        </div>
                    </div>
                )}
            </div>

            <section aria-label={chartMode ? "Chart and table preview" : "CSV preview"} className={`flex min-w-0 flex-col overflow-hidden ${stage}`}>
                <div className={stageBar}>
                    <h2 className="text-sm font-bold">{chartMode ? "Chart preview" : "Table preview"}</h2>
                    {!chartMode && (
                        <div className="flex gap-2">
                            <Button type="button" variant="outline" size="sm" className={onChassisButton} onClick={() => void copy()} disabled={!output}><Copy />{copyStatus === "Copied" ? "Copied" : "Copy"}</Button>
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className={onChassisButton}
                                disabled={!output}
                                onClick={() => output && downloadBlob(new Blob([output.text], { type: "text/plain;charset=utf-8" }), `csv-studio.${output.extension}`)}
                            >
                                <Download /> Download
                            </Button>
                        </div>
                    )}
                </div>
                <div className="dark flex min-h-40 flex-col gap-3 p-4 text-foreground">
                <p aria-live="polite" className="text-xs text-muted-foreground">
                    {copyStatus && <span className={copyStatus === "Copied" ? "sr-only" : undefined}>{copyStatus} </span>}
                    {!current ? "Updating preview…" : output?.summary ?? (result && tableSize(result.table))}
                    {current && parsed.kind === "empty" && "Paste CSV or choose a file to preview it here."}
                </p>
                {current && error && <Alert variant="destructive" role="alert"><AlertDescription className="whitespace-pre-line">{error}</AlertDescription></Alert>}
                {issues.length > 0 && <p className="whitespace-pre-line text-xs text-muted-foreground">{issues.join("\n")}</p>}
                {current && result?.chart && <CsvBars chart={result.chart} />}
                {current && result && <TablePreview table={result.table} />}
                </div>
            </section>
        </div>
    );
}

function TablePreview({ table }: { table: CsvTable }) {
    const columns = table.headers.slice(0, tableColumnLimit);
    const rows = table.rows.slice(0, tableRowLimit);
    const truncated = rows.length < table.rows.length || columns.length < table.headers.length;

    return (
        <>
            {truncated && <p className="text-xs text-muted-foreground">Showing {rows.length} of {table.rows.length} rows and {columns.length} of {table.headers.length} columns.</p>}
            <div tabIndex={0} role="region" aria-label="Scrollable CSV table" className="max-h-[34rem] overflow-auto rounded-md border border-border focus-visible:outline-ring">
                <table className="w-full border-collapse text-left text-xs">
                    <caption className="sr-only">CSV table preview</caption>
                    <thead className="sticky top-0 bg-muted">
                        <tr>
                            {columns.map((header, index) => <th key={index} scope="col" className="border-b border-border px-3 py-2 font-medium">{header || `Column ${index + 1}`}</th>)}
                        </tr>
                    </thead>
                    <tbody>
                        {rows.map((row, index) => (
                            <tr key={index} className="border-b border-border last:border-b-0">
                                {columns.map((_, index) => <td key={index} className="max-w-56 whitespace-pre-wrap wrap-anywhere px-3 py-2 font-mono">{row[index]}</td>)}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            {rows.length === 0 && <p className="text-xs text-muted-foreground">The table has no data rows.</p>}
        </>
    );
}

function CsvBars({ chart }: { chart: ReturnType<typeof chartCsv> }) {
    const format = new Intl.NumberFormat("en", { maximumSignificantDigits: 15 });
    let minimum = 0;
    let maximum = 0;
    for (const { value } of chart.points) {
        minimum = Math.min(minimum, value);
        maximum = Math.max(maximum, value);
    }
    const scale = (value: number) => (maximum === minimum ? 0 : ((value - minimum) / (maximum - minimum)) * 100);
    const origin = scale(0);
    const visible = chart.points.slice(0, barLimit);

    return (
        <figure className="space-y-3 rounded-md border border-border bg-card p-4">
            <figcaption className="text-sm font-medium">{chart.valueColumn || "Value"} by {chart.labelColumn || "label"}</figcaption>
            <ul aria-label="Chart values" className="space-y-2">
                {visible.map(({ row, label, value }) => {
                    const end = scale(value);
                    return (
                        <li key={row} className="grid grid-cols-[minmax(0,1fr)_minmax(3rem,2fr)_auto] items-center gap-2 text-xs">
                            <span className="wrap-anywhere">{label}</span>
                            <span aria-hidden="true" className="relative h-3 bg-muted">
                                <span className="absolute inset-y-0 w-px bg-muted-foreground" style={{ left: `${origin}%` }} />
                                <span className="absolute inset-y-0 bg-primary" style={{ left: `${Math.min(origin, end)}%`, width: `${Math.abs(end - origin)}%` }} />
                            </span>
                            <span className="font-mono">{format.format(value)}</span>
                        </li>
                    );
                })}
            </ul>
            {visible.length < chart.points.length && <p className="text-xs text-muted-foreground">Showing {visible.length} of {chart.points.length} points.</p>}
            {chart.skipped > 0 && <p className="text-xs text-muted-foreground">{chart.skipped} rows skipped because their values were empty or non-numeric.</p>}
        </figure>
    );
}
