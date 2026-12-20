"use client";

import { useEffect, useMemo, useState } from "react";
import {
    fluidClamp,
    FONT_PAIRINGS,
    FONT_STACKS,
    fontPairingCss,
    GENERIC_FAMILIES,
    layoutGrid,
    num,
    SCALE_RATIOS,
    spacingScale,
    spacingTokens,
    stackFamilies,
    typeScale,
    typeScaleTokens,
    type FluidInput,
    type SpacingMethod,
    type TypeScaleInput,
} from "@/lib/design-wave-4";
import { cn } from "@/lib/utils";
import { CodeOutput, escapeHtml, Group, Notice, NumberControl, Segmented, SelectControl, SwitchControl, TextControl, TokenOutput, ToolLayout, ViewportFrame, ViewportPicker } from "./shared";

const UNITS = [
    { value: "rem", label: "rem" },
    { value: "px", label: "px" },
] as const;

function attempt<T>(fn: () => T): { value: T; error: null } | { value: null; error: string } {
    try {
        return { value: fn(), error: null };
    } catch (e) {
        return { value: null, error: e instanceof Error ? e.message : "Check the values." };
    }
}

// ------------------------------------------------------------------ type scale

export function TypeScaleTool() {
    const [input, setInput] = useState<TypeScaleInput>({ base: 16, ratio: 1.25, stepsUp: 5, stepsDown: 2, unit: "rem", root: 16 });
    const [fluid, setFluid] = useState({ on: true, base: 18, ratio: 1.333, minViewport: 360, maxViewport: 1280 });
    const [viewport, setViewport] = useState(375);
    const [sample, setSample] = useState("The quick brown fox jumps over the lazy dog");
    const [stack, setStack] = useState(FONT_STACKS[0].stack);
    const change = (patch: Partial<TypeScaleInput>) => setInput((v) => ({ ...v, ...patch }));
    const result = attempt(() => typeScale({ ...input, fluid: fluid.on ? fluid : undefined }));
    const steps = result.value ?? [];
    const sizeAt = (s: (typeof steps)[number]) =>
        s.maxPx === undefined ? s.px : fluidClamp({ minSize: s.px, maxSize: s.maxPx, minViewport: fluid.minViewport, maxViewport: fluid.maxViewport, root: input.root, unit: input.unit }).at(viewport);
    const css = `:root {\n${steps.map((s) => `  --text-${s.name}: ${s.css};`).join("\n")}\n}`;
    const body = steps
        .map((s) => `<div class="row"><span class="tag">${s.name} · ${num(sizeAt(s), 1)}px</span><p style="font-size:var(--text-${s.name})">${escapeHtml(sample)}</p></div>`)
        .join("");
    const ratioOptions = SCALE_RATIOS.map((r) => ({ value: String(r.value), label: r.label }));
    return (
        <ToolLayout
            controls={
                <>
                    <Group title={fluid.on ? "Small screens" : "Scale"}>
                        <NumberControl label="Base size" unit="px" value={input.base} min={8} max={40} step={0.5} onChange={(base) => change({ base })} />
                        <SelectControl label="Ratio" value={String(input.ratio)} options={ratioOptions} onChange={(r) => change({ ratio: Number(r) })} />
                    </Group>
                    <SwitchControl label="Fluid scale between two viewports" checked={fluid.on} onChange={(on) => setFluid((f) => ({ ...f, on }))} />
                    {fluid.on && (
                        <Group title="Large screens">
                            <NumberControl label="Base size" unit="px" value={fluid.base} min={8} max={48} step={0.5} onChange={(base) => setFluid((f) => ({ ...f, base }))} />
                            <SelectControl label="Ratio" value={String(fluid.ratio)} options={ratioOptions} onChange={(r) => setFluid((f) => ({ ...f, ratio: Number(r) }))} />
                            <div className="grid grid-cols-2 gap-3">
                                <NumberControl label="Min viewport" unit="px" value={fluid.minViewport} min={240} max={1200} slider={false} onChange={(minViewport) => setFluid((f) => ({ ...f, minViewport }))} />
                                <NumberControl label="Max viewport" unit="px" value={fluid.maxViewport} min={480} max={2560} slider={false} onChange={(maxViewport) => setFluid((f) => ({ ...f, maxViewport }))} />
                            </div>
                        </Group>
                    )}
                    <div className="grid grid-cols-2 gap-3">
                        <NumberControl label="Steps up" value={input.stepsUp} min={1} max={8} onChange={(stepsUp) => change({ stepsUp })} />
                        <NumberControl label="Steps down" value={input.stepsDown} min={0} max={3} onChange={(stepsDown) => change({ stepsDown })} />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <Segmented label="Unit" value={input.unit} options={UNITS} onChange={(unit) => change({ unit })} />
                        <NumberControl label="Root size" unit="px" value={input.root} min={8} max={32} slider={false} onChange={(root) => change({ root })} />
                    </div>
                    <TextControl label="Sample text" value={sample} onChange={setSample} />
                    <SelectControl label="Preview font" value={stack} options={FONT_STACKS.map((f) => ({ value: f.stack, label: f.name }))} onChange={setStack} />
                </>
            }
            preview={
                <>
                    {result.error && <Notice tone="error">{result.error}</Notice>}
                    <ViewportPicker value={viewport} onChange={setViewport} />
                    <ViewportFrame
                        title={`Type scale at ${viewport}px`}
                        width={viewport}
                        height={520}
                        css={`${css}body{font-family:${stack}}.row{margin:0 0 16px}.tag{font:11px/1 ui-monospace,monospace;color:#71717a}p{margin:4px 0 0;line-height:1.15;overflow-wrap:anywhere}`}
                        body={body}
                    />
                    <CodeOutput code={css} filename="type-scale.css" />
                    {steps.length > 0 && <TokenOutput name="type-scale" sets={[typeScaleTokens(steps, input.unit, input.root)]} />}
                </>
            }
        />
    );
}

// ------------------------------------------------------------------ clamp / responsive font

const SAMPLE_VIEWPORTS = [320, 375, 768, 1024, 1280, 1440, 1920];
const PROPERTIES = ["font-size", "padding", "margin", "gap", "width", "border-radius"].map((value) => ({ value, label: value }));

function FluidChart({ input, at }: { input: FluidInput; at: (v: number) => number }) {
    const w = 320;
    const h = 140;
    const xs = [240, 2000];
    const lo = Math.min(input.minSize, input.maxSize);
    const hi = Math.max(input.minSize, input.maxSize);
    const pad = (hi - lo) * 0.15 || 4;
    const y = (v: number) => h - 16 - ((v - (lo - pad)) / (hi - lo + pad * 2)) * (h - 32);
    const x = (v: number) => 24 + ((v - xs[0]) / (xs[1] - xs[0])) * (w - 36);
    const points = [xs[0], input.minViewport, input.maxViewport, xs[1]].map((v) => `${x(v).toFixed(1)},${y(at(v)).toFixed(1)}`).join(" ");
    return (
        <svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Value by viewport width" className="w-full rounded-md border bg-background text-foreground">
            <line x1={24} x2={w - 12} y1={h - 16} y2={h - 16} stroke="currentColor" strokeOpacity={0.2} />
            {[input.minViewport, input.maxViewport].map((v) => (
                <g key={v}>
                    <line x1={x(v)} x2={x(v)} y1={8} y2={h - 16} stroke="currentColor" strokeOpacity={0.15} strokeDasharray="3 3" />
                    <text x={x(v)} y={h - 4} fontSize={9} textAnchor="middle" fill="currentColor" fillOpacity={0.6}>
                        {v}px
                    </text>
                </g>
            ))}
            <polyline points={points} fill="none" stroke="var(--primary)" strokeWidth={2} />
            <text x={4} y={y(lo) + 3} fontSize={9} fill="currentColor" fillOpacity={0.6}>
                {num(lo, 1)}
            </text>
            <text x={4} y={y(hi) + 3} fontSize={9} fill="currentColor" fillOpacity={0.6}>
                {num(hi, 1)}
            </text>
        </svg>
    );
}

export function FluidTool({ variant }: { variant: "clamp" | "font" }) {
    const [input, setInput] = useState<FluidInput>(variant === "font" ? { minSize: 18, maxSize: 28, minViewport: 360, maxViewport: 1280, root: 16, unit: "rem" } : { minSize: 16, maxSize: 48, minViewport: 360, maxViewport: 1280, root: 16, unit: "rem" });
    const [property, setProperty] = useState("font-size");
    const [lineHeight, setLineHeight] = useState(1.3);
    const [viewport, setViewport] = useState(768);
    const [text, setText] = useState("Fluid type grows with the screen");
    const change = (patch: Partial<FluidInput>) => setInput((v) => ({ ...v, ...patch }));
    const result = attempt(() => fluidClamp(input));
    const fluid = result.value;
    const prop = variant === "font" ? "font-size" : property;
    const code = fluid ? `${prop}: ${fluid.css};${variant === "font" ? `\nline-height: ${num(lineHeight, 2)};` : ""}` : "";
    const sampleBody =
        prop === "font-size"
            ? `<p class="demo">${escapeHtml(text)}</p>`
            : `<div class="demo-box"><div class="demo">${prop}</div><div class="demo">${prop}</div></div>`;
    const sampleCss = !fluid
        ? ""
        : prop === "font-size"
          ? `.demo{margin:0;font-weight:700;font-size:${fluid.css};line-height:${lineHeight};overflow-wrap:anywhere}`
          : prop === "gap"
            ? `.demo-box{display:flex;gap:${fluid.css}}.demo{flex:1;background:#ccfbf1;padding:12px;font:12px ui-monospace,monospace}`
            : `.demo-box{display:flex;flex-direction:column;gap:8px}.demo{background:#0d9488;color:#fff;font:12px ui-monospace,monospace;${prop === "width" ? `width:${fluid.css}` : prop === "border-radius" ? `border-radius:${fluid.css};padding:16px` : `${prop}:${fluid.css}`}}`;
    return (
        <ToolLayout
            controls={
                <>
                    {variant === "clamp" && <SelectControl label="Property" value={property} options={PROPERTIES} onChange={setProperty} />}
                    {variant === "font" && <TextControl label="Preview text" value={text} onChange={setText} />}
                    <div className="grid grid-cols-2 gap-3">
                        <NumberControl label={variant === "font" ? "Min font size" : "Min value"} unit="px" value={input.minSize} min={1} max={400} slider={false} onChange={(minSize) => change({ minSize })} />
                        <NumberControl label={variant === "font" ? "Max font size" : "Max value"} unit="px" value={input.maxSize} min={1} max={400} slider={false} onChange={(maxSize) => change({ maxSize })} />
                        <NumberControl label="Min viewport" unit="px" value={input.minViewport} min={200} max={2000} slider={false} onChange={(minViewport) => change({ minViewport })} />
                        <NumberControl label="Max viewport" unit="px" value={input.maxViewport} min={300} max={4000} slider={false} onChange={(maxViewport) => change({ maxViewport })} />
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                        <Segmented label="Output unit" value={input.unit} options={UNITS} onChange={(unit) => change({ unit })} />
                        <NumberControl label="Root size" unit="px" value={input.root} min={8} max={32} slider={false} onChange={(root) => change({ root })} />
                    </div>
                    {variant === "font" && <NumberControl label="Line height" value={lineHeight} min={0.9} max={2.2} step={0.05} onChange={setLineHeight} />}
                </>
            }
            preview={
                <>
                    {result.error && <Notice tone="error">{result.error}</Notice>}
                    {fluid && (
                        <>
                            <CodeOutput code={code} filename={variant === "font" ? "responsive-font.css" : "clamp.css"} />
                            {fluid.warnings.map((w) => (
                                <Notice key={w} tone="warning">
                                    {w}
                                </Notice>
                            ))}
                            <FluidChart input={input} at={fluid.at} />
                            <div className="overflow-x-auto">
                                <table className="w-full text-xs">
                                    <caption className="sr-only">Computed value by viewport</caption>
                                    <thead>
                                        <tr className="border-b text-left text-muted-foreground">
                                            <th className="py-1 pr-3 font-normal">Viewport</th>
                                            {SAMPLE_VIEWPORTS.map((v) => (
                                                <th key={v} className="py-1 pr-3 font-normal">
                                                    {v}
                                                </th>
                                            ))}
                                        </tr>
                                    </thead>
                                    <tbody>
                                        <tr className="font-mono">
                                            <td className="py-1 pr-3 text-muted-foreground">px</td>
                                            {SAMPLE_VIEWPORTS.map((v) => (
                                                <td key={v} className="py-1 pr-3">
                                                    {num(fluid.at(v), 2)}
                                                </td>
                                            ))}
                                        </tr>
                                    </tbody>
                                </table>
                            </div>
                            <ViewportPicker value={viewport} onChange={setViewport} />
                            <p className="text-xs text-muted-foreground">
                                At {viewport}px wide: <span className="font-mono text-foreground">{num(fluid.at(viewport), 2)}px</span>
                            </p>
                            <ViewportFrame title={`Preview at ${viewport}px`} width={viewport} height={variant === "font" ? 280 : 220} css={sampleCss} body={sampleBody} />
                        </>
                    )}
                </>
            }
        />
    );
}

// ------------------------------------------------------------------ spacing

export function SpacingTool() {
    const [base, setBase] = useState(4);
    const [method, setMethod] = useState<SpacingMethod>("linear");
    const [ratio, setRatio] = useState(1.5);
    const [count, setCount] = useState(12);
    const [unit, setUnit] = useState<"rem" | "px">("rem");
    const [root, setRoot] = useState(16);
    const result = attempt(() => spacingScale({ base, method, ratio, count, unit, root }));
    const steps = result.value ?? [];
    const largest = Math.max(1, ...steps.map((s) => s.px));
    return (
        <ToolLayout
            controls={
                <>
                    <NumberControl label="Base unit" unit="px" value={base} min={1} max={16} onChange={setBase} />
                    <Segmented
                        label="Scale"
                        value={method}
                        options={[
                            { value: "linear", label: "Multiples" },
                            { value: "geometric", label: "Geometric" },
                            { value: "fibonacci", label: "Fibonacci" },
                        ]}
                        onChange={setMethod}
                    />
                    {method === "geometric" && <SelectControl label="Ratio" value={String(ratio)} options={SCALE_RATIOS.map((r) => ({ value: String(r.value), label: r.label }))} onChange={(r) => setRatio(Number(r))} />}
                    <NumberControl label="Steps" value={count} min={3} max={method === "linear" ? 16 : 12} onChange={setCount} />
                    <div className="grid grid-cols-2 gap-3">
                        <Segmented label="Unit" value={unit} options={UNITS} onChange={setUnit} />
                        <NumberControl label="Root size" unit="px" value={root} min={8} max={32} slider={false} onChange={setRoot} />
                    </div>
                    <Notice>{method === "linear" ? "Names follow Tailwind’s 4px convention: spacing-4 is 4 × the base unit." : "“md” is 4 × the base unit; each step multiplies by the ratio."}</Notice>
                </>
            }
            preview={
                <>
                    {result.error && <Notice tone="error">{result.error}</Notice>}
                    <ul className="flex flex-col gap-1.5 rounded-md border p-3" aria-label="Spacing scale">
                        {steps.map((s) => (
                            <li key={s.name} className="grid grid-cols-[4rem_minmax(0,1fr)_5.5rem] items-center gap-3 text-xs">
                                <span className="font-mono">{s.name}</span>
                                <span className="h-4 bg-primary/70" style={{ width: `${Math.max(0.5, (s.px / largest) * 100)}%` }} />
                                <span className="text-right font-mono text-muted-foreground">
                                    {num(s.px, 2)}px{unit === "rem" ? ` · ${s.css}` : ""}
                                </span>
                            </li>
                        ))}
                    </ul>
                    {steps.length > 0 && <TokenOutput name="spacing" sets={[spacingTokens(steps, unit, root)]} />}
                </>
            }
        />
    );
}

// ------------------------------------------------------------------ grid

export function GridTool() {
    const [g, setG] = useState({ container: 1200, columns: 12, gutter: 24, margin: 24 });
    const [viewport, setViewport] = useState(1280);
    const result = attempt(() => layoutGrid(g));
    const grid = result.value;
    const cols = Array.from({ length: g.columns }, (_, i) => `<div class="col">${i + 1}</div>`).join("");
    return (
        <ToolLayout
            controls={
                <>
                    <NumberControl label="Container width" unit="px" value={g.container} min={240} max={2560} onChange={(container) => setG((v) => ({ ...v, container }))} />
                    <NumberControl label="Columns" value={g.columns} min={1} max={24} onChange={(columns) => setG((v) => ({ ...v, columns: Math.round(columns) }))} />
                    <NumberControl label="Gutter" unit="px" value={g.gutter} min={0} max={80} onChange={(gutter) => setG((v) => ({ ...v, gutter }))} />
                    <NumberControl label="Outer margin" unit="px" value={g.margin} min={0} max={120} onChange={(margin) => setG((v) => ({ ...v, margin }))} />
                </>
            }
            preview={
                <>
                    {result.error && <Notice tone="error">{result.error}</Notice>}
                    {grid && (
                        <>
                            <dl className="grid grid-cols-2 gap-3 rounded-md border p-3 text-xs sm:grid-cols-4">
                                {[
                                    ["Column", `${num(grid.column, 2)}px`],
                                    ["Content", `${num(grid.content, 2)}px`],
                                    ["Column %", `${num(grid.columnPercent, 3)}%`],
                                    ["Gutter %", `${num(grid.gutterPercent, 3)}%`],
                                ].map(([k, v]) => (
                                    <div key={k}>
                                        <dt className="text-muted-foreground">{k}</dt>
                                        <dd className="font-mono">{v}</dd>
                                    </div>
                                ))}
                            </dl>
                            <ViewportPicker value={viewport} onChange={setViewport} />
                            <ViewportFrame
                                title={`Grid at ${viewport}px`}
                                width={viewport}
                                height={200}
                                css={`body{padding:24px 0}${grid.css.split("\n\n")[0]}.col{height:140px;background:rgb(13 148 136 / .18);outline:1px solid rgb(13 148 136 / .5);font:11px ui-monospace,monospace;color:#0f766e;padding:4px}`}
                                body={`<div class="grid">${cols}</div>`}
                            />
                            {viewport < g.container && <Notice>The viewport is narrower than the container, so columns shrink proportionally.</Notice>}
                            <div className="overflow-x-auto">
                                <table className="w-full text-xs">
                                    <caption className="sr-only">Width of each column span</caption>
                                    <thead>
                                        <tr className="border-b text-left text-muted-foreground">
                                            <th className="py-1 pr-3 font-normal">Span</th>
                                            <th className="py-1 pr-3 font-normal">Width at full container</th>
                                        </tr>
                                    </thead>
                                    <tbody className="font-mono">
                                        {grid.spans.map((s) => (
                                            <tr key={s.span} className="border-b last:border-0">
                                                <td className="py-1 pr-3">{s.span}</td>
                                                <td className="py-1 pr-3">{num(s.px, 2)}px</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                            <CodeOutput code={grid.css} filename="grid.css" />
                        </>
                    )}
                </>
            }
        />
    );
}

// ------------------------------------------------------------------ font pairing

/** First family in a stack that this device actually has, found by measuring text. */
function installedFamily(stack: string) {
    const ctx = document.createElement("canvas").getContext("2d");
    if (!ctx) return null;
    const sample = "mmmmmmmmmmlli1WQ@#%&gjy";
    for (const family of stackFamilies(stack)) {
        if (GENERIC_FAMILIES.has(family)) return `${family} (browser default)`;
        for (const fallback of ["monospace", "serif", "sans-serif"]) {
            ctx.font = `72px ${fallback}`;
            const base = ctx.measureText(sample).width;
            ctx.font = `72px "${family}", ${fallback}`;
            if (ctx.measureText(sample).width !== base) return family;
        }
    }
    return null;
}

function useInstalled(stack: string) {
    const [found, setFound] = useState<string | null | undefined>(undefined);
    useEffect(() => {
        // Measuring fonts needs the DOM, so it runs after mount.
        setFound(installedFamily(stack));
    }, [stack]);
    return found;
}

const SAMPLE_ARTICLE = `<article><p class="kicker">Field notes</p><h1>Good type makes reading effortless</h1><p class="lede">A heading face sets the voice; a body face carries the reading. The pair should contrast in structure but agree in proportion.</p><h2>Rhythm and measure</h2><p>Keep lines between 45 and 75 characters and give paragraphs room to breathe. Line height around 1.5 works for most body text, tighter for large headings.</p><p>Numbers 0123456789 · “Quotes” · Ligatures fi fl · <em>Italic emphasis</em> · <strong>Bold strength</strong></p></article>`;

export function FontPairingTool() {
    const [heading, setHeading] = useState(FONT_STACKS.find((f) => f.name === "Didone")!.stack);
    const [body, setBody] = useState(FONT_STACKS.find((f) => f.name === "Neo-grotesque")!.stack);
    const [weight, setWeight] = useState(700);
    const [size, setSize] = useState(17);
    const [lineHeight, setLineHeight] = useState(1.6);
    const [viewport, setViewport] = useState(375);
    const headingFound = useInstalled(heading);
    const bodyFound = useInstalled(body);
    const stackOptions = FONT_STACKS.map((f) => ({ value: f.stack, label: `${f.name} · ${f.category}` }));
    const css = fontPairingCss({ name: "", stack: heading, category: "serif" }, { name: "", stack: body, category: "sans-serif" }, weight, size, lineHeight);
    const frameCss = useMemo(
        () => `${css}body{padding:24px;color:#18181b}article{max-width:68ch;margin:auto}.kicker{font:600 12px/1 var(--font-body);letter-spacing:.08em;text-transform:uppercase;color:#0f766e}h1{font-size:clamp(2rem,1.2rem + 3.5vw,3.25rem);margin:.4em 0}h2{font-size:1.5rem;margin:1.4em 0 .4em}.lede{font-size:1.15em;color:#3f3f46}`,
        [css],
    );
    const status = (found: string | null | undefined) => (found === undefined ? "Checking…" : found ? `Renders with ${found}` : "None installed here: the generic fallback is used");
    return (
        <ToolLayout
            controls={
                <>
                    <Group title="Suggested pairs">
                        <ul className="flex flex-col divide-y">
                            {FONT_PAIRINGS.map((p) => {
                                const h = FONT_STACKS.find((f) => f.name === p.heading)!;
                                const b = FONT_STACKS.find((f) => f.name === p.body)!;
                                const active = h.stack === heading && b.stack === body;
                                return (
                                    <li key={`${p.heading}-${p.body}`}>
                                        <button
                                            type="button"
                                            aria-pressed={active}
                                            onClick={() => {
                                                setHeading(h.stack);
                                                setBody(b.stack);
                                            }}
                                            className={cn("flex w-full flex-col items-start gap-0.5 px-2 py-2 text-left hover:bg-muted", active && "bg-muted")}
                                        >
                                            <span className="text-base leading-tight" style={{ fontFamily: h.stack, fontWeight: 700 }}>
                                                {p.heading} + <span style={{ fontFamily: b.stack, fontWeight: 400 }}>{p.body}</span>
                                            </span>
                                            <span className="text-[11px] text-muted-foreground">{p.why}</span>
                                        </button>
                                    </li>
                                );
                            })}
                        </ul>
                    </Group>
                    <SelectControl label="Heading font" value={heading} options={stackOptions.some((o) => o.value === heading) ? stackOptions : [...stackOptions, { value: heading, label: "Custom stack" }]} onChange={setHeading} />
                    <TextControl label="Heading stack (editable)" value={heading} onChange={setHeading} />
                    <Notice>{status(headingFound)}</Notice>
                    <SelectControl label="Body font" value={body} options={stackOptions.some((o) => o.value === body) ? stackOptions : [...stackOptions, { value: body, label: "Custom stack" }]} onChange={setBody} />
                    <TextControl label="Body stack (editable)" value={body} onChange={setBody} />
                    <Notice>{status(bodyFound)}</Notice>
                    <NumberControl label="Heading weight" value={weight} min={300} max={900} step={100} onChange={setWeight} />
                    <NumberControl label="Body size" unit="px" value={size} min={12} max={24} step={0.5} onChange={setSize} />
                    <NumberControl label="Body line height" value={lineHeight} min={1.1} max={2} step={0.05} onChange={setLineHeight} />
                </>
            }
            preview={
                <>
                    <Notice>Uses fonts already on this device; nothing is downloaded. Visitors without a family see the next one in the stack.</Notice>
                    <ViewportPicker value={viewport} onChange={setViewport} />
                    <ViewportFrame title={`Font pairing at ${viewport}px`} width={viewport} height={560} css={frameCss} body={SAMPLE_ARTICLE} />
                    <CodeOutput code={css} filename="font-pairing.css" />
                    <TokenOutput
                        name="font-pairing"
                        sets={[
                            {
                                namespace: "font",
                                tokens: [
                                    { name: "heading", css: heading, dtcg: { $type: "fontFamily", $value: stackFamilies(heading) } },
                                    { name: "body", css: body, dtcg: { $type: "fontFamily", $value: stackFamilies(body) } },
                                ],
                            },
                        ]}
                    />
                </>
            }
        />
    );
}
