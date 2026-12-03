"use client";

import type { ComponentType } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { CodeImageTool } from "./code-image";
import { BlobTool, ButtonTool, GradientTool, RadiusTool, ShadowTool, TextShadowTool } from "./css-tools";
import { FontInspectorTool } from "./font-inspector";
import { BackgroundGeneratorTool, ColorBlindnessSimulatorTool, CssPatternTool, ImageColorBlindnessTool, MeshGradientTool, NoiseTextureTool, PatternGeneratorTool } from "./graphics-tools";
import { FluidTool, FontPairingTool, GridTool, SpacingTool, TypeScaleTool } from "./type-tools";

/**
 * Visual Wave 4 design tools. Calculators (px-to-rem, dpi-calculator,
 * viewport-calculator, aspect-ratio, golden-ratio) use the generic
 * ActionWorkspace through designWave4Actions instead.
 */
const TOOLS: Record<string, ComponentType> = {
    // CSS, typography and layout
    "gradient-generator": GradientTool,
    "css-shadow": ShadowTool,
    "border-radius": RadiusTool,
    "type-scale": TypeScaleTool,
    "font-pairing": FontPairingTool,
    "font-inspector": FontInspectorTool,
    "spacing-calculator": SpacingTool,
    "text-shadow-generator": TextShadowTool,
    "css-button-generator": ButtonTool,
    "css-blob-generator": BlobTool,
    "clamp-generator": () => <FluidTool variant="clamp" />,
    "responsive-font-calculator": () => <FluidTool variant="font" />,
    "grid-calculator": GridTool,
    // Graphics and accessibility previews
    "image-color-blindness": ImageColorBlindnessTool,
    "color-blindness-simulator": ColorBlindnessSimulatorTool,
    "background-generator": BackgroundGeneratorTool,
    "mesh-gradient-generator": MeshGradientTool,
    "pattern-generator": PatternGeneratorTool,
    "noise-texture-generator": NoiseTextureTool,
    "css-pattern-generator": CssPatternTool,
    "code-to-image": CodeImageTool,
};

export const DESIGN_WORKSPACE_SLUGS: readonly string[] = Object.keys(TOOLS);

export function DesignWorkspace({ slug }: { slug: string }) {
    const Tool = Object.hasOwn(TOOLS, slug) ? TOOLS[slug] : null;
    if (!Tool) {
        return (
            <Alert variant="destructive">
                <AlertDescription>This tool is unavailable right now.</AlertDescription>
            </Alert>
        );
    }
    return <Tool />;
}
