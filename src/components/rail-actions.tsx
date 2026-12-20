"use client";

import { ThemeToggle } from "@/components/theme-toggle";
import { CurrentToolPin } from "@/components/tool-library";
import { OfflineTool } from "@/components/offline-tool";

/**
 * One client boundary for the rail's buttons. As separate siblings in the server-rendered
 * rail, a late chunk could suspend one during hydration and shift the `useId` values of the
 * others (React drops the sibling's tree slot on replay), so the theme menu's ids mismatched.
 */
export function RailActions() {
    return (
        <div className="flex shrink-0 items-center gap-1">
            <CurrentToolPin />
            <OfflineTool />
            <ThemeToggle />
        </div>
    );
}
