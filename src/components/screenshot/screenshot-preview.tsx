"use client";

import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import {
    drawComposition,
    drawStitch,
    planLayout,
    stitchLayout,
    type KitStyle,
    type Measure,
    type Size,
    type Target,
} from "@/lib/screenshot-kit";
import { checkerboard } from "@/components/image/shared";

type Box = { maxWidth: number; maxHeight: number };

/**
 * Size a preview canvas to fit the box (in CSS pixels) at the device pixel ratio and return
 * the scale from output pixels to canvas pixels, plus the CSS size.
 */
function fitCanvas(canvas: HTMLCanvasElement, output: Size, box: Box) {
    const css = Math.min(1, box.maxWidth / output.width, box.maxHeight / output.height);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.max(1, Math.round(output.width * css * dpr));
    canvas.height = Math.max(1, Math.round(output.height * css * dpr));
    canvas.style.width = `${Math.round(output.width * css)}px`;
    canvas.style.aspectRatio = `${output.width} / ${output.height}`;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    const scale = canvas.width / output.width;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    return { ctx, scale };
}

/** Live preview drawn with the same code as the export, scaled down. */
export function KitPreview({
    image,
    source,
    style,
    caption,
    target,
    measure,
    box = { maxWidth: 640, maxHeight: 520 },
    className,
}: {
    image: CanvasImageSource;
    source: Size;
    style: KitStyle;
    caption: string;
    target: Target | null;
    measure: Measure;
    box?: Box;
    className?: string;
}) {
    const ref = useRef<HTMLCanvasElement>(null);
    const plan = planLayout(source, style, caption, target, measure);

    useEffect(() => {
        const canvas = ref.current;
        if (!canvas) return;
        const fitted = fitCanvas(canvas, plan, box);
        if (fitted) drawComposition(fitted.ctx, plan, image, source, style, fitted.scale);
    });

    return (
        <figure className={cn("flex min-w-0 flex-col items-center gap-1", className)}>
            <div className={cn("flex max-w-full items-center justify-center border p-2", checkerboard)}>
                <canvas ref={ref} className="h-auto max-w-full" role="img" aria-label={`Preview, ${plan.width}×${plan.height} px`} />
            </div>
            <figcaption className="text-center text-xs text-muted-foreground">
                {target ? `${target.label} · ` : "Original size · "}
                <span className="font-mono">
                    {plan.width}×{plan.height}
                </span>
            </figcaption>
        </figure>
    );
}

export function StitchPreview({
    images,
    direction,
    gap,
    match,
    background,
}: {
    images: { image: CanvasImageSource; width: number; height: number }[];
    direction: "vertical" | "horizontal";
    gap: number;
    match: boolean;
    background: string;
}) {
    const ref = useRef<HTMLCanvasElement>(null);
    const layout = stitchLayout(images, direction, gap, match);

    useEffect(() => {
        const canvas = ref.current;
        if (!canvas) return;
        const fitted = fitCanvas(canvas, layout, { maxWidth: 720, maxHeight: 640 });
        if (fitted) drawStitch(fitted.ctx, layout, images.map((i) => i.image), background);
    });

    return (
        <figure className="flex min-w-0 flex-col items-center gap-1">
            <div className={cn("flex max-w-full items-center justify-center border p-2", checkerboard)}>
                <canvas ref={ref} className="h-auto max-w-full" role="img" aria-label={`Stitched preview, ${layout.width}×${layout.height} px`} />
            </div>
            <figcaption className="text-xs text-muted-foreground">
                Output · <span className="font-mono">{layout.width}×{layout.height}</span>
            </figcaption>
        </figure>
    );
}
