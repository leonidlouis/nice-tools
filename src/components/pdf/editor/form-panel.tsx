"use client";

import { useId } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import type { FormField } from "@/lib/pdf/editor";

export type FormValues = Record<string, string | boolean | string[]>;

/** Inputs for the AcroForm fields pdf-lib can fill. */
export function FormPanel({ fields, values, onChange, flatten, onFlattenChange }: {
    fields: FormField[] | null;
    values: FormValues;
    onChange: (values: FormValues) => void;
    flatten: boolean;
    onFlattenChange: (flatten: boolean) => void;
}) {
    const id = useId();
    if (!fields) return <p className="text-sm text-muted-foreground">Reading form fields…</p>;
    if (!fields.length) return <p className="text-sm text-muted-foreground">This PDF has no fillable form fields.</p>;
    const set = (name: string, value: string | boolean | string[]) => onChange({ ...values, [name]: value });
    return (
        <div className="flex flex-col gap-4">
            <div className="grid gap-4 sm:grid-cols-2">
                {fields.map((f, i) => {
                    const fid = `${id}-${i}`;
                    const value = values[f.name] ?? f.value;
                    const label = (
                        <Label htmlFor={fid} className="break-all">
                            {f.name}
                            {f.readOnly && <span className="font-normal text-muted-foreground"> (read only)</span>}
                        </Label>
                    );
                    if (f.type === "checkbox") {
                        return (
                            <div key={f.name} className="flex items-center gap-2">
                                <Checkbox id={fid} disabled={f.readOnly} checked={value === true} onCheckedChange={(c) => set(f.name, c === true)} />
                                {label}
                            </div>
                        );
                    }
                    if (f.type === "dropdown" || f.type === "radio") {
                        return (
                            <div key={f.name} className="flex flex-col gap-1.5">
                                {label}
                                <Select disabled={f.readOnly} value={String(value) || undefined} onValueChange={(v) => set(f.name, v)}>
                                    <SelectTrigger id={fid} className="w-full">
                                        <SelectValue placeholder="Choose…" />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {f.options.filter(Boolean).map((o) => (
                                            <SelectItem key={o} value={o}>{o}</SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>
                        );
                    }
                    if (f.type === "list") {
                        const chosen = Array.isArray(value) ? value : [];
                        return (
                            <fieldset key={f.name} className="flex flex-col gap-1.5">
                                <legend className="text-xs font-medium">{f.name}</legend>
                                {f.options.map((o, k) => (
                                    <div key={o} className="flex items-center gap-2">
                                        <Checkbox
                                            id={`${fid}-${k}`}
                                            disabled={f.readOnly}
                                            checked={chosen.includes(o)}
                                            onCheckedChange={(c) => set(f.name, c === true ? [...chosen, o] : chosen.filter((x) => x !== o))}
                                        />
                                        <Label htmlFor={`${fid}-${k}`}>{o}</Label>
                                    </div>
                                ))}
                            </fieldset>
                        );
                    }
                    return (
                        <div key={f.name} className="flex flex-col gap-1.5">
                            {label}
                            {f.type === "text" && f.multiline ? (
                                <Textarea id={fid} rows={3} disabled={f.readOnly} value={String(value)} onChange={(e) => set(f.name, e.target.value)} />
                            ) : (
                                <Input id={fid} disabled={f.readOnly} value={String(value)} onChange={(e) => set(f.name, e.target.value)} />
                            )}
                        </div>
                    );
                })}
            </div>
            <div className="flex items-center gap-2 border-t pt-3">
                <Switch id={`${id}-flatten`} checked={flatten} onCheckedChange={onFlattenChange} />
                <Label htmlFor={`${id}-flatten`}>Flatten the form so values can no longer be edited</Label>
            </div>
            <p className="text-xs text-muted-foreground">Text, checkbox, dropdown, radio and list fields are supported. Signature fields and scripted (XFA) forms are not.</p>
        </div>
    );
}
