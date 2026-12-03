import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/app-sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SearchButton, ToolSearchProvider } from "@/components/tool-search";
import { ThemeToggle } from "@/components/theme-toggle";
import { CurrentToolPin } from "@/components/tool-library";
import { OfflineTool } from "@/components/offline-tool";

export default function AppLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    return (
        <TooltipProvider delayDuration={0}>
            <ToolSearchProvider>
                <SidebarProvider defaultOpen={false}>
                    <AppSidebar />
                    <SidebarInset className="min-w-0">
                        <header className="sticky top-0 z-20 flex h-12 shrink-0 items-center gap-2 border-b bg-background/90 px-4 backdrop-blur">
                            <SidebarTrigger className="-ml-1" />
                            <SearchButton className="min-w-0 flex-1 sm:w-72 sm:flex-none" />
                            <div className="ml-auto flex shrink-0 items-center">
                                <CurrentToolPin />
                                <OfflineTool />
                                <ThemeToggle />
                            </div>
                        </header>
                        <main className="flex-1">{children}</main>
                    </SidebarInset>
                </SidebarProvider>
            </ToolSearchProvider>
        </TooltipProvider>
    );
}
