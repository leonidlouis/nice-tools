"use client";

import { useId, useRef, useState } from "react";
import { Copy, Download, Eye, EyeOff, ExternalLink } from "lucide-react";
import { ErrorNote, FileDrop } from "@/components/files/shared";
import { useObjectUrl } from "@/components/image/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { makeQr, scanQr, vcardPayload, wifiPayload } from "@/lib/code-tools";
import { downloadBlob } from "@/lib/download";
import { Check, CodePreview, useGenerated } from "./shared";
import { panel } from "@/components/workbench";

/** Renders the QR, then decodes the exported PNG to prove it reads back exactly. */
async function verifiedQr(payload: string) {
    const images = await makeQr(payload);
    const decoded = await scanQr(images.png).catch(() => null);
    return { ...images, verified: decoded === payload };
}

function attempt<T>(build: () => T): { value: T | null; error: string } {
    try {
        return { value: build(), error: "" };
    } catch (cause) {
        return { value: null, error: cause instanceof Error ? cause.message : "Check the fields." };
    }
}

function QrResult({ payload, inputError, filename, alt, revealPayload }: {
    payload: string | null;
    inputError: string;
    filename: string;
    alt: string;
    revealPayload: boolean;
}) {
    const { value, shown, error, busy } = useGenerated(payload, verifiedQr);
    const message = inputError || error;
    return (
        <CodePreview images={payload ? value : undefined} shown={payload ? shown : undefined} alt={alt} filename={filename} busy={busy}>
            <ErrorNote message={message} />
            {payload && value && (
                <Check ok={value.verified}>
                    {value.verified
                        ? `The exported PNG decodes to the exact ${revealPayload ? "content" : "network details"} entered.`
                        : "The exported PNG did not decode to the same content. Try shorter content."}
                </Check>
            )}
        </CodePreview>
    );
}

function Field({ id, label, children }: { id: string; label: string; children: (id: string) => React.ReactNode }) {
    return (
        <div className="flex min-w-0 flex-col gap-1.5">
            <Label htmlFor={id}>{label}</Label>
            {children(id)}
        </div>
    );
}

export function QrGenerator() {
    const id = useId();
    const [text, setText] = useState("https://example.com");
    const bytes = new TextEncoder().encode(text).length;
    return (
        <div className="grid min-w-0 items-start gap-6 lg:grid-cols-2">
            <div className={`flex flex-col gap-1.5 ${panel}`}>
                <Label htmlFor={`${id}-text`}>Text or link</Label>
                <Textarea id={`${id}-text`} value={text} onChange={(event) => setText(event.target.value)} className="min-h-40 font-mono text-xs" spellCheck={false} />
                <p className="text-xs text-muted-foreground">{bytes.toLocaleString()} bytes · error correction M</p>
            </div>
            <QrResult payload={text.trim() ? text : null} inputError="" filename="qr-code" alt="Generated QR code" revealPayload />
        </div>
    );
}

export function WifiQr() {
    const id = useId();
    const [ssid, setSsid] = useState("");
    const [password, setPassword] = useState("");
    const [security, setSecurity] = useState<"WPA" | "WEP" | "nopass">("WPA");
    const [hidden, setHidden] = useState(false);
    const [show, setShow] = useState(false);
    const touched = Boolean(ssid || password);
    const { value, error } = attempt(() => wifiPayload({ ssid, password, security, hidden }));

    // Credentials stay in component state only: no storage, URL or autocomplete history.
    return (
        <div className="grid min-w-0 items-start gap-6 lg:grid-cols-2">
            <form className={`flex flex-col gap-3 ${panel}`} autoComplete="off" onSubmit={(event) => event.preventDefault()}>
                <Field id={`${id}-ssid`} label="Network name (SSID)">
                    {(fieldId) => <Input id={fieldId} value={ssid} onChange={(event) => setSsid(event.target.value)} autoComplete="off" spellCheck={false} data-1p-ignore data-lpignore="true" />}
                </Field>
                <Field id={`${id}-security`} label="Security">
                    {(fieldId) => (
                        <Select value={security} onValueChange={(next) => setSecurity(next as typeof security)}>
                            <SelectTrigger id={fieldId} className="w-full"><SelectValue /></SelectTrigger>
                            <SelectContent>
                                <SelectItem value="WPA">WPA / WPA2 / WPA3</SelectItem>
                                <SelectItem value="WEP">WEP</SelectItem>
                                <SelectItem value="nopass">None (open network)</SelectItem>
                            </SelectContent>
                        </Select>
                    )}
                </Field>
                {security !== "nopass" && (
                    <Field id={`${id}-password`} label="Password">
                        {(fieldId) => (
                            <div className="flex gap-2">
                                <Input id={fieldId} type={show ? "text" : "password"} value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="off" spellCheck={false} data-1p-ignore data-lpignore="true" />
                                <Button type="button" variant="outline" size="icon" aria-label={show ? "Hide password" : "Show password"} aria-pressed={show} onClick={() => setShow(!show)}>
                                    {show ? <EyeOff /> : <Eye />}
                                </Button>
                            </div>
                        )}
                    </Field>
                )}
                <div className="flex items-center gap-2">
                    <Checkbox id={`${id}-hidden`} checked={hidden} onCheckedChange={(next) => setHidden(next === true)} />
                    <Label htmlFor={`${id}-hidden`}>Hidden network</Label>
                </div>
                <p className="text-xs text-muted-foreground">The network details stay in this tab and are cleared when you leave the page. They are never saved or sent anywhere.</p>
                <Button type="button" variant="outline" className="self-start" onClick={() => { setSsid(""); setPassword(""); setHidden(false); }}>Clear fields</Button>
            </form>
            <QrResult payload={value} inputError={touched ? error : ""} filename="wifi-qr" alt="Wi-Fi QR code" revealPayload={false} />
        </div>
    );
}

const contactFields = [
    ["firstName", "First name"], ["lastName", "Last name"], ["company", "Company"], ["title", "Job title"],
    ["phone", "Phone"], ["email", "Email"], ["website", "Website"],
] as const;
type ContactKey = (typeof contactFields)[number][0];

export function VCardQr() {
    const id = useId();
    const [contact, setContact] = useState<Record<ContactKey, string>>({ firstName: "", lastName: "", company: "", title: "", phone: "", email: "", website: "" });
    const touched = Object.values(contact).some(Boolean);
    const { value, error } = attempt(() => vcardPayload(contact));

    return (
        <div className="grid min-w-0 items-start gap-6 lg:grid-cols-2">
            <div className={`flex flex-col gap-3 ${panel}`}>
                <div className="grid gap-3 sm:grid-cols-2">
                    {contactFields.map(([key, label]) => (
                        <Field key={key} id={`${id}-${key}`} label={label}>
                            {(fieldId) => (
                                <Input
                                    id={fieldId}
                                    value={contact[key]}
                                    type={key === "email" ? "email" : key === "phone" ? "tel" : key === "website" ? "url" : "text"}
                                    placeholder={key === "website" ? "https://" : undefined}
                                    onChange={(event) => setContact((previous) => ({ ...previous, [key]: event.target.value }))}
                                />
                            )}
                        </Field>
                    ))}
                </div>
                {value && (
                    <>
                        <pre className="max-h-48 overflow-auto rounded-md border bg-muted/30 p-2 font-mono text-[11px]">{value}</pre>
                        <Button variant="outline" className="self-start" onClick={() => downloadBlob(new Blob([value], { type: "text/vcard" }), "contact.vcf")}>
                            <Download /> Download .vcf
                        </Button>
                    </>
                )}
            </div>
            <QrResult payload={value} inputError={touched ? error : ""} filename="contact-qr" alt="Contact QR code" revealPayload />
        </div>
    );
}

function describe(text: string) {
    if (/^https?:\/\//i.test(text) && URL.canParse(text)) return { kind: "Web link", url: new URL(text) };
    if (/^WIFI:/i.test(text)) return { kind: "Wi-Fi network" };
    if (/^BEGIN:VCARD/i.test(text)) return { kind: "Contact card" };
    if (/^mailto:/i.test(text)) return { kind: "Email address" };
    if (/^tel:/i.test(text)) return { kind: "Phone number" };
    return { kind: "Text" };
}

export function QrScanner() {
    const id = useId();
    const run = useRef(0);
    const [file, setFile] = useState<File | null>(null);
    const [result, setResult] = useState<{ text: string | null } | null>(null);
    const [error, setError] = useState("");
    const [copied, setCopied] = useState("");
    const preview = useObjectUrl(file);

    async function choose([next]: File[]) {
        if (!next) return;
        const token = ++run.current;
        setFile(null);
        setResult(null);
        setError("");
        setCopied("");
        try {
            const text = await scanQr(next);
            if (token === run.current) {
                setFile(next);
                setResult({ text });
            }
        } catch (cause) {
            if (token === run.current) setError(cause instanceof Error ? cause.message : "The image could not be scanned.");
        }
    }

    async function copy(text: string) {
        try {
            await navigator.clipboard.writeText(text);
            setCopied("Copied");
        } catch {
            setCopied("Could not copy. Select the text instead.");
        }
    }

    const info = result?.text ? describe(result.text) : null;
    return (
        <div className="grid min-w-0 items-start gap-6 lg:grid-cols-2">
            <div className={`flex flex-col gap-3 ${panel}`}>
                <FileDrop id={id} accept="image/*" label="Drop an image with a QR code" hint="PNG, JPEG, WebP, GIF, BMP or AVIF · scanned on this device" onFiles={choose} />
                {/* eslint-disable-next-line @next/next/no-img-element -- local object URL */}
                {preview && <img src={preview} alt="Image being scanned" className="max-h-72 self-center rounded-sm border border-frame object-contain" />}
            </div>
            <div className="flex min-w-0 flex-col gap-3">
                <ErrorNote message={error} />
                {result && !result.text && <Check ok={false}>No QR code was found. Try a sharper, well-lit image with the whole code visible.</Check>}
                {result?.text && info && (
                    <>
                        <div className="flex items-center gap-2"><Badge variant="secondary">{info.kind}</Badge><span className="text-xs text-muted-foreground">{result.text.length.toLocaleString()} characters</span></div>
                        <pre aria-label="Decoded content" className="max-h-80 overflow-auto whitespace-pre-wrap break-all rounded-md border bg-muted/30 p-3 font-mono text-xs">{result.text}</pre>
                        <div className="flex flex-wrap items-center gap-2">
                            <Button variant="outline" onClick={() => copy(result.text!)}><Copy /> Copy</Button>
                            {info.url && (
                                <Button asChild variant="outline">
                                    <a href={info.url.href} target="_blank" rel="noopener noreferrer nofollow"><ExternalLink /> Open {info.url.hostname}</a>
                                </Button>
                            )}
                            <span role="status" className="text-xs text-muted-foreground">{copied}</span>
                        </div>
                        {info.url && <p className="text-xs text-muted-foreground">Links are never opened automatically. Check the address above before opening it.</p>}
                    </>
                )}
            </div>
        </div>
    );
}
