"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { loadToolAction, type ActionModule } from "@/lib/tool-action-modules";
import type { ToolField, ToolOutput } from "@/lib/tool-action-types";
import { downloadBlob } from "@/lib/download";

export type ActionProps = { slug: string; fields: readonly ToolField[]; module: ActionModule };

/**
 * Field values, files and the live result of one tool action. Everything lives in
 * component state: nothing is persisted or sent anywhere. The action's module loads
 * in the browser on first run.
 */
export function useToolAction({ slug, fields, module }: ActionProps) {
    const [values, setValues] = useState(() => initialValues(fields));
    const [files, setFiles] = useState<Record<string, File>>({});
    const [output, setOutput] = useState<ToolOutput | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [pending, setPending] = useState(false);
    const [touched, setTouched] = useState(false);
    const runId = useRef(0);

    /** Resolves to true or false once this run settles, or undefined when a newer run replaced it. */
    const run = useCallback(async () => {
        const id = ++runId.current;
        setPending(true);
        try {
            const action = await loadToolAction(module, slug);
            const result = await action.run({ values, files });
            if (id !== runId.current) return;
            setOutput(result);
            setError(null);
            return true;
        } catch (e) {
            if (id !== runId.current) return;
            setOutput(null);
            setError(e instanceof Error ? e.message : "Something went wrong.");
            return false;
        } finally {
            if (id === runId.current) setPending(false);
        }
    }, [slug, module, values, files]);

    // Live result: rerun shortly after any input change.
    useEffect(() => {
        const timer = setTimeout(() => void run(), 200);
        return () => clearTimeout(timer);
    }, [run]);

    const change = (patch: Record<string, string>) => {
        setTouched(true);
        setValues((current) => {
            const next = { ...current, ...patch };
            // Switching units swaps the starting values, but keeps any number the visitor typed.
            for (const { name, variants } of fields) {
                if (!variants || !(variants.by in patch)) continue;
                if (current[name] === variants.options[current[variants.by]]?.initial) {
                    next[name] = variants.options[next[variants.by]].initial;
                }
            }
            return next;
        });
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
    const reset = () => {
        setTouched(false);
        setValues(initialValues(fields));
    };
    const download = () => {
        if (!output) return;
        downloadBlob(new Blob([output.text], { type: "text/plain;charset=utf-8" }), `${slug}.${output.extension ?? "txt"}`);
    };

    return { values, files, output, error, pending, touched, setTouched, change, setFile, reset, run, download };
}

/** Copies text and names what was copied for a moment, for button feedback. */
export function useCopy() {
    const [copied, setCopied] = useState<string | null>(null);
    const copy = async (text: string, name: string) => {
        await navigator.clipboard.writeText(text);
        setCopied(name);
        setTimeout(() => setCopied(null), 1500);
    };
    return { copied, copy };
}

function initialValues(fields: readonly ToolField[]) {
    return Object.fromEntries(fields.filter((f) => f.kind !== "file" && f.kind !== "presets").map((f) => [f.name, initialValue(f)]));
}

function initialValue(field: ToolField) {
    if (field.initial !== undefined) return field.initial;
    if (field.kind === "checkbox") return "false";
    if (field.kind === "select") return field.options?.[0]?.value ?? "";
    return "";
}
