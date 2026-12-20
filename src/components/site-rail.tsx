import Image from "next/image";
import Link from "next/link";
import { SearchButton } from "@/components/tool-search";
import { ThemeToggle } from "@/components/theme-toggle";
import { CurrentToolPin } from "@/components/tool-library";
import { OfflineTool } from "@/components/offline-tool";

const links = [
    { href: "/#categories", label: "Categories" },
    { href: "/#workflows", label: "Workflows" },
    { href: "/#privacy", label: "Offline & privacy" },
];

/** The one top bar: name plate, search, section links and the current tool's actions. */
export function SiteRail() {
    return (
        <header className="sticky top-0 z-30 border-b-[1.5px] border-frame bg-background">
            <div className="mx-auto flex min-h-15 w-full max-w-[1320px] items-center gap-3 px-4 py-2 sm:px-6 lg:px-10">
                <Link href="/" className="flex shrink-0 items-center gap-2.5 rounded-md py-1 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                    <span className="grid size-9 place-items-center overflow-hidden rounded-md border-[1.5px] border-frame bg-chassis shadow-plate-sm">
                        <Image src="/icon.png" alt="" width={32} height={32} className="size-full" priority />
                    </span>
                    <span className="hidden leading-none min-[420px]:flex min-[420px]:flex-col">
                        <span className="font-heading text-lg font-extrabold tracking-tight">bylouis</span>
                        <span className="font-mono text-[0.7rem] text-muted-foreground">tools.bylouis.io</span>
                    </span>
                </Link>
                <SearchButton className="mx-auto h-10 min-w-0 flex-1 sm:max-w-md" />
                <nav aria-label="Sections" className="hidden shrink-0 items-center gap-1 xl:flex">
                    {links.map(link => (
                        <Link key={link.href} href={link.href} prefetch={false}
                            className="rounded-md px-3 py-2 text-sm font-medium whitespace-nowrap hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                            {link.label}
                        </Link>
                    ))}
                </nav>
                <div className="flex shrink-0 items-center gap-1">
                    <CurrentToolPin />
                    <OfflineTool />
                    <ThemeToggle />
                </div>
            </div>
        </header>
    );
}

const support = [
    { href: "https://www.buymeacoffee.com/louvre_", label: "Buy me a coffee" },
    { href: "https://saweria.co/louvre325", label: "Saweria (ID)" },
];

export function SiteFooter() {
    return (
        <footer className="border-t-[1.5px] border-frame">
            <div className="mx-auto flex w-full max-w-[1320px] flex-wrap items-center gap-x-6 gap-y-2 px-4 py-6 text-sm text-muted-foreground sm:px-6 lg:px-10">
                <p className="mr-auto">
                    Made by Louis at{" "}
                    <a href="https://bylouis.io" target="_blank" rel="noopener noreferrer" className="text-foreground underline underline-offset-4">bylouis.io</a>.
                    {" "}Runs in your browser.
                </p>
                <Link href="/#categories" prefetch={false} className="hover:text-foreground">All tools</Link>
                <Link href="/settings" prefetch={false} className="hover:text-foreground">Settings</Link>
                {support.map(link => (
                    <a key={link.href} href={link.href} target="_blank" rel="noopener noreferrer" className="hover:text-foreground">{link.label}</a>
                ))}
            </div>
        </footer>
    );
}
