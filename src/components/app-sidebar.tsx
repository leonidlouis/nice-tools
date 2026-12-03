"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { ChevronRight, ChevronUp, Heart, House } from "lucide-react";

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
    Sidebar,
    SidebarContent,
    SidebarFooter,
    SidebarGroup,
    SidebarGroupContent,
    SidebarHeader,
    SidebarMenu,
    SidebarMenuButton,
    SidebarMenuItem,
    SidebarMenuSub,
    SidebarMenuSubButton,
    SidebarMenuSubItem,
    useSidebar,
} from "@/components/ui/sidebar";
import { toolsByCategory } from "@/lib/catalog";
import { CATEGORY_ICONS } from "@/components/category-icon";

const groups = toolsByCategory();

const supportLinks = [
    { title: "Buy me a coffee", href: "https://www.buymeacoffee.com/louvre_", emoji: "☕" },
    { title: "Saweria (ID 🇮🇩)", href: "https://saweria.co/louvre325", emoji: "💸" },
];

export function AppSidebar() {
    const pathname = usePathname();
    const { state, setOpen, isMobile, setOpenMobile } = useSidebar();
    const closeOnMobile = () => isMobile && setOpenMobile(false);

    return (
        <Sidebar collapsible="icon" variant="inset">
            <SidebarHeader>
                <SidebarMenu>
                    <SidebarMenuItem>
                        <SidebarMenuButton size="lg" asChild>
                            <Link href="/" onClick={closeOnMobile}>
                                <Image src="/icon.png" alt="" width={32} height={32} className="size-8 rounded-none" />
                                <div className="grid flex-1 text-left leading-tight">
                                    <span className="truncate text-sm font-semibold">Tools</span>
                                    <span className="truncate text-muted-foreground">bylouis.io</span>
                                </div>
                            </Link>
                        </SidebarMenuButton>
                    </SidebarMenuItem>
                </SidebarMenu>
            </SidebarHeader>

            <SidebarContent>
                <SidebarGroup>
                    <SidebarGroupContent>
                        <SidebarMenu>
                            <SidebarMenuItem>
                                <SidebarMenuButton asChild isActive={pathname === "/"} tooltip="All tools">
                                    <Link href="/" onClick={closeOnMobile}>
                                        <House />
                                        <span>All tools</span>
                                    </Link>
                                </SidebarMenuButton>
                            </SidebarMenuItem>
                            {groups.map((group) => {
                                const Icon = CATEGORY_ICONS[group.id];
                                const active = group.tools.some((t) => t.href === pathname);
                                return (
                                    <Collapsible key={group.id} defaultOpen={active} className="group/collapsible" asChild>
                                        <SidebarMenuItem>
                                            <CollapsibleTrigger asChild>
                                                <SidebarMenuButton
                                                    tooltip={group.label}
                                                    isActive={active && state === "collapsed"}
                                                    onClick={() => state === "collapsed" && setOpen(true)}
                                                >
                                                    <Icon />
                                                    <span>{group.label}</span>
                                                    <ChevronRight className="ml-auto transition-transform group-data-[state=open]/collapsible:rotate-90" />
                                                </SidebarMenuButton>
                                            </CollapsibleTrigger>
                                            <CollapsibleContent>
                                                <SidebarMenuSub>
                                                    {group.tools.map((tool) => (
                                                        <SidebarMenuSubItem key={tool.slug}>
                                                            <SidebarMenuSubButton asChild isActive={pathname === tool.href}>
                                                                <Link href={tool.href} prefetch={false} onClick={closeOnMobile}>
                                                                    <span>{tool.title}</span>
                                                                </Link>
                                                            </SidebarMenuSubButton>
                                                        </SidebarMenuSubItem>
                                                    ))}
                                                </SidebarMenuSub>
                                            </CollapsibleContent>
                                        </SidebarMenuItem>
                                    </Collapsible>
                                );
                            })}
                        </SidebarMenu>
                    </SidebarGroupContent>
                </SidebarGroup>
            </SidebarContent>

            <SidebarFooter>
                <SidebarMenu>
                    <Collapsible className="group/collapsible">
                        <SidebarMenuItem>
                            <CollapsibleTrigger asChild>
                                <SidebarMenuButton tooltip="Support">
                                    <Heart />
                                    <span>Support</span>
                                    <ChevronUp className="ml-auto transition-transform group-data-[state=open]/collapsible:rotate-180" />
                                </SidebarMenuButton>
                            </CollapsibleTrigger>
                            <CollapsibleContent>
                                <SidebarMenuSub>
                                    {supportLinks.map((link) => (
                                        <SidebarMenuSubItem key={link.title}>
                                            <SidebarMenuSubButton asChild>
                                                <a href={link.href} target="_blank" rel="noopener noreferrer">
                                                    <span>{link.emoji}</span>
                                                    <span>{link.title}</span>
                                                </a>
                                            </SidebarMenuSubButton>
                                        </SidebarMenuSubItem>
                                    ))}
                                </SidebarMenuSub>
                            </CollapsibleContent>
                        </SidebarMenuItem>
                    </Collapsible>
                </SidebarMenu>
            </SidebarFooter>
        </Sidebar>
    );
}
