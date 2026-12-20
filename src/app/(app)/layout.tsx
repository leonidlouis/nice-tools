import { TooltipProvider } from "@/components/ui/tooltip";
import { ToolSearchProvider } from "@/components/tool-search";
import { SiteFooter, SiteRail } from "@/components/site-rail";

export default function AppLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    return (
        <TooltipProvider delayDuration={0}>
            <ToolSearchProvider>
                <div className="flex min-h-svh flex-col">
                    <SiteRail />
                    <div className="flex-1">{children}</div>
                    <SiteFooter />
                </div>
            </ToolSearchProvider>
        </TooltipProvider>
    );
}
