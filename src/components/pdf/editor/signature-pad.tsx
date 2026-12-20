"use client";

import { useId, useRef, useState } from "react";
import { Eraser } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

export type SignatureImage = { bytes: Uint8Array; url: string; aspect: number; label: string };

const PAD_W = 560;
const PAD_H = 200;

/** Crops a canvas to its non-transparent pixels and returns PNG bytes. */
async function trimmedPng(canvas: HTMLCanvasElement): Promise<{ bytes: Uint8Array; aspect: number; url: string } | null> {
    const ctx = canvas.getContext("2d")!;
    const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    let minX = width, minY = height, maxX = -1, maxY = -1;
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            if (data[(y * width + x) * 4 + 3] > 8) {
                if (x < minX) minX = x;
                if (x > maxX) maxX = x;
                if (y < minY) minY = y;
                if (y > maxY) maxY = y;
            }
        }
    }
    if (maxX < 0) return null;
    const pad = 4;
    minX = Math.max(0, minX - pad);
    minY = Math.max(0, minY - pad);
    maxX = Math.min(width - 1, maxX + pad);
    maxY = Math.min(height - 1, maxY + pad);
    const out = document.createElement("canvas");
    out.width = maxX - minX + 1;
    out.height = maxY - minY + 1;
    out.getContext("2d")!.drawImage(canvas, minX, minY, out.width, out.height, 0, 0, out.width, out.height);
    const blob = await new Promise<Blob | null>((resolve) => out.toBlob(resolve, "image/png"));
    if (!blob) return null;
    return { bytes: new Uint8Array(await blob.arrayBuffer()), aspect: out.width / out.height, url: out.toDataURL("image/png") };
}

/** Draw a signature, type one, or import an image. Everything stays on the device. */
export function SignaturePad({ open, onOpenChange, onDone }: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onDone: (image: SignatureImage) => void;
}) {
    const id = useId();
    const canvas = useRef<HTMLCanvasElement>(null);
    const drawing = useRef(false);
    const [tab, setTab] = useState("draw");
    const [ink, setInk] = useState("#0b1f66");
    const [typed, setTyped] = useState("");
    const [dirty, setDirty] = useState(false);
    const [error, setError] = useState<string | null>(null);


    const ctx = () => {
        const c = canvas.current?.getContext("2d");
        if (!c) return null;
        c.lineCap = "round";
        c.lineJoin = "round";
        c.lineWidth = 2.6;
        c.strokeStyle = ink;
        return c;
    };

    const pos = (e: React.PointerEvent<HTMLCanvasElement>) => {
        const r = e.currentTarget.getBoundingClientRect();
        return [((e.clientX - r.left) / r.width) * PAD_W, ((e.clientY - r.top) / r.height) * PAD_H] as const;
    };

    const clear = () => {
        canvas.current?.getContext("2d")?.clearRect(0, 0, PAD_W, PAD_H);
        setDirty(false);
    };

    const finish = async (source: HTMLCanvasElement, label: string) => {
        const result = await trimmedPng(source);
        if (!result) {
            setError("Nothing to use yet.");
            return;
        }
        onDone({ ...result, label });
        onOpenChange(false);
        clear();
    };

    const signTyped = async () => {
        if (!typed.trim()) return;
        const c = document.createElement("canvas");
        c.width = 1200;
        c.height = 240;
        const g = c.getContext("2d")!;
        g.fillStyle = ink;
        g.font = "italic 120px 'Snell Roundhand', 'Segoe Script', 'Brush Script MT', cursive";
        g.textBaseline = "middle";
        g.fillText(typed.trim(), 20, 120, 1160);
        await finish(c, typed.trim());
    };

    const importImage = async (file: File | undefined) => {
        if (!file) return;
        setError(null);
        try {
            const bitmap = await createImageBitmap(file);
            const c = document.createElement("canvas");
            const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
            c.width = Math.max(1, Math.round(bitmap.width * scale));
            c.height = Math.max(1, Math.round(bitmap.height * scale));
            c.getContext("2d")!.drawImage(bitmap, 0, 0, c.width, c.height);
            bitmap.close();
            await finish(c, file.name);
        } catch {
            setError("That image could not be read. Use PNG, JPEG or WebP.");
        }
    };

    return (
        <Dialog
            open={open}
            onOpenChange={(next) => {
                if (!next) {
                    setDirty(false);
                    setError(null);
                }
                onOpenChange(next);
            }}
        >
            <DialogContent className="sm:max-w-2xl">
                <DialogHeader>
                    <DialogTitle>Add a signature</DialogTitle>
                    <DialogDescription>Draw, type or import one. It is placed as an image and never leaves this page.</DialogDescription>
                </DialogHeader>
                <Tabs value={tab} onValueChange={setTab}>
                    <TabsList>
                        <TabsTrigger value="draw">Draw</TabsTrigger>
                        <TabsTrigger value="type">Type</TabsTrigger>
                        <TabsTrigger value="import">Import</TabsTrigger>
                    </TabsList>
                    <TabsContent value="draw" className="flex flex-col gap-3">
                        <canvas
                            ref={canvas}
                            width={PAD_W}
                            height={PAD_H}
                            aria-label="Signature drawing area"
                            className="w-full touch-none rounded-md border bg-white"
                            style={{ aspectRatio: `${PAD_W} / ${PAD_H}` }}
                            onPointerDown={(e) => {
                                const c = ctx();
                                if (!c) return;
                                e.currentTarget.setPointerCapture(e.pointerId);
                                drawing.current = true;
                                const [x, y] = pos(e);
                                c.beginPath();
                                c.moveTo(x, y);
                                c.lineTo(x + 0.1, y + 0.1);
                                c.stroke();
                            }}
                            onPointerMove={(e) => {
                                if (!drawing.current) return;
                                const c = ctx();
                                if (!c) return;
                                const [x, y] = pos(e);
                                c.lineTo(x, y);
                                c.stroke();
                                setDirty(true);
                            }}
                            onPointerUp={() => (drawing.current = false)}
                            onPointerCancel={() => (drawing.current = false)}
                        />
                        <div className="flex items-center gap-2">
                            <Label htmlFor={`${id}-ink`}>Ink</Label>
                            <input id={`${id}-ink`} type="color" value={ink} onChange={(e) => setInk(e.target.value)} className="h-7 w-10 rounded-md border bg-transparent" />
                            <Button variant="ghost" size="sm" onClick={clear} disabled={!dirty}>
                                <Eraser />
                                Clear
                            </Button>
                        </div>
                    </TabsContent>
                    <TabsContent value="type" className="flex flex-col gap-2">
                        <Label htmlFor={`${id}-typed`}>Your name</Label>
                        <Input id={`${id}-typed`} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Ada Lovelace" />
                        <p className="rounded-md border bg-white px-3 py-4 text-3xl text-[#0b1f66] italic" style={{ fontFamily: "'Snell Roundhand', 'Segoe Script', 'Brush Script MT', cursive", color: ink }}>
                            {typed || "Preview"}
                        </p>
                    </TabsContent>
                    <TabsContent value="import" className="flex flex-col gap-2">
                        <Label htmlFor={`${id}-file`}>Signature image</Label>
                        <Input id={`${id}-file`} type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => void importImage(e.target.files?.[0])} />
                        <p className="text-xs text-muted-foreground">A PNG with a transparent background looks best. Transparent edges are trimmed.</p>
                    </TabsContent>
                </Tabs>
                {error && (
                    <Alert variant="destructive">
                        <AlertDescription>{error}</AlertDescription>
                    </Alert>
                )}
                <DialogFooter>
                    {tab === "draw" && (
                        <Button disabled={!dirty} onClick={() => canvas.current && void finish(canvas.current, "Drawn signature")}>
                            Use signature
                        </Button>
                    )}
                    {tab === "type" && (
                        <Button disabled={!typed.trim()} onClick={() => void signTyped()}>
                            Use signature
                        </Button>
                    )}
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
