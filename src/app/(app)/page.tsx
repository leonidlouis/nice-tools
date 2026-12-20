import Link from "next/link";
import { SearchButton } from "@/components/tool-search";
import { ToolLibrary } from "@/components/tool-library";
import { ChooseFileButton, StartWithFile } from "@/components/start-with-file";
import { CategoryExplorer } from "@/components/category-tool-grid";
import { FileMatrix } from "@/components/home/file-matrix";
import { JsonLd } from "@/components/json-ld";
import { Button } from "@/components/ui/button";
import { familyClasses } from "@/lib/category-family";
import { getTool, TOOLS, toolsByCategory } from "@/lib/catalog";
import { websiteJsonLd } from "@/lib/seo";
import { cn } from "@/lib/utils";

const wrap = "mx-auto w-full max-w-[1320px] px-4 sm:px-6 lg:px-10";
const sectionPad = "py-[clamp(44px,5.5vw,76px)]";

const workflowSteps: Record<string, string> = {
    "release-pack": "Screenshots + clip → store, web & social assets",
    "web-images": "Resize → WebP + SVG → ZIP",
    "share-check": "Review metadata → verified ZIP + report",
    "screenshot-studio": "Ordered set → styled → several sizes",
    "demo-clip-pack": "1 clip → WebM + WebP + poster",
};

const privacyPoints = [
    { title: "Nothing leaves your browser", body: "Files, pasted text and results are processed in this tab. There is no upload step and no server queue." },
    { title: "Prepare any tool for offline use", body: "Every tool page has a “Prepare for offline use” button in the top rail. Use the tool online once, save it, and reopen it on a flight or train." },
    { title: "No accounts, no file quotas", body: "Open a link, do the work, download the result. Pinned tools and recent history stay in this browser’s storage." },
];

const keptRows = [
    { label: "Your files and text", value: "Processed in this tab. Never uploaded." },
    { label: "Pinned and recent tools", value: "This browser’s storage. Up to 20 pins." },
    { label: "Offline copies", value: "Saved by your browser when you prepare a tool." },
    { label: "Analytics", value: "Anonymous page-view and event counts. Do Not Track or Global Privacy Control turns them off." },
];

function SectionHead({ id, title, children, dark }: { id: string; title: string; children: React.ReactNode; dark?: boolean }) {
    return (
        <div className="mb-[clamp(22px,3vw,34px)] flex flex-wrap items-end justify-between gap-4">
            <h2 id={id} className="font-heading text-[clamp(1.85rem,3.2vw,2.75rem)] leading-[1.05] font-extrabold tracking-[-0.025em]">{title}</h2>
            <p className={cn("max-w-[48ch] text-[15.5px]", dark ? "text-on-chassis-muted" : "text-muted-foreground")}>{children}</p>
        </div>
    );
}

export default function HomePage() {
    const groups = toolsByCategory();
    const workflows = Object.keys(workflowSteps).flatMap(slug => getTool(slug) ?? []);
    const compress = getTool("image-compress");
    const json = getTool("json-formatter");
    const sample: [string, string | number][] = [
        ["site", "tools.bylouis.io"], ["tools", TOOLS.length], ["categories", groups.length], ["workflows", workflows.length], ["uploads", 0],
    ];

    return (
        <div className="animate-in fade-in duration-500">
            <JsonLd data={websiteJsonLd} />

            <section aria-label="Overview" className="border-b-[1.5px] border-frame py-[clamp(28px,4.5vw,56px)]">
                <div className={cn(wrap, "grid gap-[clamp(24px,3.8vw,52px)] lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]")}>
                    <div className="flex flex-col justify-between gap-6 py-1.5">
                        <h1 className="max-w-[15ch] font-heading text-[clamp(2.05rem,4.7vw,4.35rem)] leading-[0.99] font-extrabold tracking-[-0.035em]">
                            {TOOLS.length} browser tools.<br /><span className="text-accent-text">Zero uploads.</span>
                        </h1>
                        <p className="max-w-[44ch] text-[clamp(1.0625rem,1.35vw,1.25rem)] leading-[1.48] text-muted-foreground">
                            Free tools for images, PDFs, video, data and code, built by Louis. Every tool runs directly on your
                            device, with no accounts and no files leaving your browser.
                        </p>
                        <div className="flex flex-wrap items-center gap-3">
                            <ChooseFileButton />
                            <Button asChild variant="outline" size="lg"><a href="#categories">Browse {groups.length} categories</a></Button>
                        </div>
                        <p className="border-t-[1.5px] border-border pt-4 text-[14.5px] text-muted-foreground">
                            <strong className="font-bold text-foreground">Free, local-only, and ready offline.</strong>{" "}
                            Pin up to 20 tools, or prepare any tool page for offline use.
                        </p>
                    </div>
                    <StartWithFile />
                </div>
            </section>

            <ToolLibrary />

            <section aria-labelledby="live-title" className="border-b-[1.5px] border-frame bg-chassis py-[clamp(40px,5vw,68px)] text-on-chassis">
                <div className={wrap}>
                    <SectionHead id="live-title" title="Work straight in the browser." dark>
                        File tools and text tools share one uncluttered worktop: live output beside direct controls, with no upload queue.
                    </SectionHead>
                    <div className="grid gap-5 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)]">
                        {compress && (
                            <PreviewCard title={compress.title} href={compress.href}>
                                <div aria-hidden="true" className="grid items-center gap-4 rounded-md border border-chassis-border bg-chassis p-3.5 sm:grid-cols-[160px_minmax(0,1fr)]">
                                    <div className="relative aspect-4/3 w-full max-w-56 overflow-hidden rounded-[4px] border border-chassis-border bg-[linear-gradient(#f3efe6_0_62%,#d9d4c8_62%)]">
                                        <span className="absolute top-[18%] left-[12%] h-[62%] w-[26%] rounded-t-full bg-[#2357d6]" />
                                        <span className="absolute top-[30%] left-[44%] h-[50%] w-[40%] bg-[#2a2d33]" />
                                        <span className="absolute top-[22%] left-[48%] h-[9%] w-[30%] bg-[#ff550d]" />
                                        <span className="absolute inset-y-0 left-1/2 w-px bg-white/80" />
                                        <span className="absolute bottom-1 left-1 rounded-[3px] bg-black/60 px-1 font-mono text-[10px] text-white">before</span>
                                        <span className="absolute right-1 bottom-1 rounded-[3px] bg-black/60 px-1 font-mono text-[10px] text-white">after</span>
                                    </div>
                                    <div className="flex min-w-0 flex-col gap-3 font-mono text-[12.5px] text-on-chassis-muted">
                                        <span>Format <span className="text-on-chassis">WebP</span> · JPEG · PNG</span>
                                        <span className="flex items-center gap-3">
                                            Quality
                                            <span className="relative h-1.5 flex-1 rounded-full bg-[#2a2f3a]">
                                                <span className="absolute inset-y-0 left-0 w-3/4 rounded-full bg-primary" />
                                                <span className="absolute top-1/2 left-3/4 size-3.5 -translate-1/2 rounded-full border-2 border-chassis bg-primary" />
                                            </span>
                                            <span className="text-on-chassis">75</span>
                                        </span>
                                        <span>Saved bytes shown per file</span>
                                    </div>
                                </div>
                                <p className="text-[13.5px] leading-[1.45] text-on-chassis-muted">{compress.description} Processed on your computer.</p>
                            </PreviewCard>
                        )}
                        {json && (
                            <PreviewCard title={json.title} href={json.href}>
                                <pre aria-label="Sample formatted JSON" className="min-h-38 overflow-x-auto rounded-md border border-chassis-border bg-chassis p-3.5 font-mono text-[12.5px] leading-[1.55]">
                                    {"{\n"}
                                    {sample.map(([key, value], i) => (
                                        <span key={key}>
                                            {"  "}<span className="text-[#7cc4ff]">&quot;{key}&quot;</span>:{" "}
                                            {typeof value === "number"
                                                ? <span className="text-[#ffb26b]">{value}</span>
                                                : <span className="text-[#9ce8b0]">&quot;{value}&quot;</span>}
                                            {i < sample.length - 1 ? ",\n" : "\n"}
                                        </span>
                                    ))}
                                    {"}"}
                                </pre>
                                <p className="text-[13.5px] leading-[1.45] text-on-chassis-muted">{json.description} Paste, format, copy.</p>
                            </PreviewCard>
                        )}
                    </div>
                </div>
            </section>

            <section id="categories" aria-labelledby="categories-title" className={cn("relative scroll-mt-16 border-b-[1.5px] border-frame", sectionPad)}>
                {/* Old category anchors (/#pdf from tool breadcrumbs) land here; the explorer opens that drawer. */}
                <div aria-hidden="true" className="absolute top-0">
                    {groups.map(group => <span key={group.id} id={group.id} className="block scroll-mt-16" />)}
                </div>
                <div className={wrap}>
                    <SectionHead id="categories-title" title={`${groups.length} categories, ${TOOLS.length} tools.`}>
                        Open a drawer to browse tools by task. Press ⌘K from anywhere to jump to one by name.
                    </SectionHead>
                    <CategoryExplorer />
                </div>
            </section>

            <section id="workflows" aria-labelledby="workflows-title" className={cn("scroll-mt-16 border-b-[1.5px] border-frame bg-card", sectionPad)}>
                <div className={wrap}>
                    <SectionHead id="workflows-title" title="Five multi-step workflows.">
                        When a job takes three or four steps in a row, open a workflow to run the whole sequence and download one clean package.
                    </SectionHead>
                    <ul className="overflow-hidden rounded-lg border-[1.5px] border-frame shadow-plate">
                        {workflows.map(tool => (
                            <li key={tool.slug} className="border-b border-border last:border-b-0">
                                <Link href={tool.href} prefetch={false}
                                    className="grid items-center gap-2.5 bg-card px-5.5 py-4.5 transition-colors hover:bg-background focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset lg:grid-cols-[minmax(0,240px)_minmax(0,1fr)_minmax(0,280px)] lg:gap-4.5">
                                    <span className="flex items-center gap-2.5">
                                        <span className={cn("h-7.5 w-1.25 shrink-0 rounded-[2px]", familyClasses(tool.category).swatch)} aria-hidden="true" />
                                        <h3 className="font-heading text-lg leading-tight font-bold">{tool.title}</h3>
                                    </span>
                                    <span className="text-[14.5px] text-muted-foreground">{tool.description}</span>
                                    <span className="justify-self-start rounded-[4px] border border-border bg-background px-2.5 py-1.75 font-mono text-xs lg:justify-self-end">
                                        {workflowSteps[tool.slug]}
                                    </span>
                                </Link>
                            </li>
                        ))}
                    </ul>
                </div>
            </section>

            <section aria-labelledby="files-title" className={cn("border-b-[1.5px] border-frame", sectionPad)}>
                <div className={wrap}>
                    <SectionHead id="files-title" title="Start from the file on your desk.">
                        Drop any of these into the bay at the top and the file goes straight into the matching tool, in memory, never across a network.
                    </SectionHead>
                    <FileMatrix />
                </div>
            </section>

            <section id="privacy" aria-labelledby="privacy-title" className={cn("scroll-mt-16 border-b-[1.5px] border-frame bg-card", sectionPad)}>
                <div className={cn(wrap, "grid items-center gap-[clamp(24px,4vw,48px)] lg:grid-cols-2")}>
                    <div className="flex flex-col gap-4">
                        <h2 id="privacy-title" className="font-heading text-[clamp(1.85rem,3.2vw,2.75rem)] leading-[1.05] font-extrabold tracking-[-0.025em]">
                            Private because your files never leave.
                        </h2>
                        {privacyPoints.map(point => (
                            <div key={point.title} className="border-l-3 border-primary pl-4">
                                <h3 className="mb-1 font-heading text-lg font-bold">{point.title}</h3>
                                <p className="text-[14.5px] text-muted-foreground">{point.body}</p>
                            </div>
                        ))}
                    </div>
                    <div className="flex flex-col gap-4 rounded-lg border-[1.5px] border-frame bg-chassis p-5.5 text-on-chassis shadow-plate">
                        <div className="flex items-center gap-2.5 border-b border-chassis-border pb-3 font-heading text-[17px] font-bold">
                            <span className="size-2.25 shrink-0 rounded-full bg-[#3ee089]" aria-hidden="true" />
                            <h3>What stays where</h3>
                        </div>
                        <dl className="flex flex-col gap-2.5">
                            {keptRows.map(row => (
                                <div key={row.label} className="rounded-md border border-chassis-border bg-chassis-2 px-3.5 py-3">
                                    <dt className="text-[14.5px] font-semibold">{row.label}</dt>
                                    <dd className="mt-0.5 text-[13.5px] text-on-chassis-muted">{row.value}</dd>
                                </div>
                            ))}
                        </dl>
                    </div>
                </div>
            </section>

            <section aria-labelledby="signoff-title" className="py-[clamp(48px,6vw,84px)]">
                <div className={wrap}>
                    <div className="grid items-center gap-6 rounded-lg border-[1.5px] border-frame bg-primary p-[clamp(24px,4vw,48px)] text-primary-foreground shadow-plate lg:grid-cols-[minmax(0,1fr)_auto]">
                        <div>
                            <h2 id="signoff-title" className="max-w-[18ch] font-heading text-[clamp(2rem,4vw,3.25rem)] leading-none font-extrabold tracking-[-0.03em]">
                                Pleasant to use tools, built by Louis.
                            </h2>
                            <p className="mt-4 max-w-[46ch] text-[15.5px]">
                                {TOOLS.length} free browser tools made by one person at{" "}
                                <a href="https://bylouis.io" target="_blank" rel="noopener noreferrer" className="font-semibold underline underline-offset-4 focus-visible:ring-2 focus-visible:ring-frame focus-visible:outline-none">bylouis.io</a>.
                                Search from anywhere, drop a file in the bay above, or jump straight into a tool.
                            </p>
                        </div>
                        <div className="flex flex-wrap gap-3 lg:max-w-sm lg:justify-end">
                            <SearchButton className="h-11 w-full border-frame bg-chassis text-on-chassis hover:bg-chassis-2 hover:text-on-chassis focus-visible:ring-frame sm:w-72 [&_kbd]:bg-chassis-2 [&_kbd]:text-on-chassis" />
                            {[compress, json].map(tool => tool && (
                                <Button key={tool.slug} asChild variant="outline" size="lg" className="bg-[#fafbf7] text-[#141518] hover:bg-[#f1f2ec] hover:text-[#141518] focus-visible:ring-frame">
                                    <Link href={tool.href} prefetch={false}>{tool.title}</Link>
                                </Button>
                            ))}
                        </div>
                    </div>
                </div>
            </section>
        </div>
    );
}

function PreviewCard({ title, href, children }: { title: string; href: string; children: React.ReactNode }) {
    return (
        <article className="flex min-w-0 flex-col gap-4 rounded-lg border-[1.5px] border-chassis-border bg-chassis-2 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="font-heading text-xl font-bold">{title}</h3>
                <Link href={href} prefetch={false}
                    className="border-b-[1.5px] border-[#ff824d]/45 pb-px text-[13.5px] font-semibold text-[#ff824d] hover:border-[#ff824d] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                    Open the tool<span className="sr-only">: {title}</span>
                </Link>
            </div>
            {children}
        </article>
    );
}
