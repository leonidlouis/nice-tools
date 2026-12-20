/** Header band shared by tool and recipe pages: light surface, frame line, big title and the local-only pill. */
export function ToolHeader({ crumb, title, description }: { crumb: React.ReactNode; title: string; description: React.ReactNode }) {
    return (
        <header className="border-b-[1.5px] border-frame bg-card">
            <div className="mx-auto flex w-full max-w-6xl flex-wrap items-end justify-between gap-x-6 gap-y-3 px-4 pt-5 pb-4">
                <div className="min-w-0 space-y-1.5">
                    {crumb}
                    <h1 className="font-heading text-[clamp(1.65rem,2.8vw,2.35rem)] leading-[1.08] font-extrabold tracking-[-0.025em] text-balance">
                        {title}
                    </h1>
                    <p className="max-w-3xl text-sm text-muted-foreground">{description}</p>
                </div>
                <p className="inline-flex items-center gap-2 rounded-md border border-border bg-background px-3 py-1.5 text-xs font-semibold">
                    <span aria-hidden className="size-2 shrink-0 rounded-full bg-success" />
                    Runs locally · nothing uploaded
                </p>
            </div>
        </header>
    );
}
