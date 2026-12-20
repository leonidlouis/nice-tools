/**
 * Workshop Bench surfaces shared by the tool workspaces.
 * `panel` frames a light control deck; `stage` is the dark chassis a preview sits on.
 * Inside a stage, use text-on-chassis / text-on-chassis-muted, or wrap shadcn controls
 * in a `dark` element so they pick up the dark tokens.
 */
export const panel = "rounded-lg border-[1.5px] border-frame bg-card p-4 shadow-plate sm:p-5";
export const stage = "rounded-lg border-[1.5px] border-frame bg-chassis text-on-chassis shadow-plate";
/** Header strip across the top of a stage. */
export const stageBar = "flex min-h-12 flex-wrap items-center justify-between gap-2 border-b border-chassis-border bg-chassis-2 px-4 py-2";
/** Gives an outline button on a stage the dark tokens and keeps it readable when disabled. */
export const onChassisButton = "dark disabled:border-chassis-border disabled:bg-chassis-2 disabled:text-on-chassis-muted disabled:opacity-100 disabled:shadow-none";
