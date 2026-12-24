import { useState, type ReactNode } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { ArrowLeftRight, BookOpen, CalendarDays, FileBarChart, Handshake, LayoutDashboard, LogOut, Menu, Settings, Users, Wallet, Wheat, Plus } from "lucide-react";
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent, SidebarHeader, SidebarMenu,
  SidebarMenuButton, SidebarMenuItem, SidebarProvider, SidebarTrigger, useSidebar,
} from "@/components/ui/sidebar";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { LoginScreen } from "./login-screen";
import { PaymentDialog } from "./payment-form";
import { RemindersBell } from "./reminders-bell";

const items = [
  { title: "Dashboard", url: "/", icon: LayoutDashboard },
  { title: "Deals", url: "/deals", icon: Handshake },
  { title: "Ledgers", url: "/ledgers", icon: BookOpen },
  { title: "Payments", url: "/payments", icon: Wallet },
  { title: "Daybook", url: "/daybook", icon: CalendarDays },
  { title: "Master Accounts", url: "/parties", icon: Users },
  { title: "Reports", url: "/reports", icon: FileBarChart },
  { title: "Tally", url: "/tally", icon: ArrowLeftRight },
  { title: "Settings", url: "/settings", icon: Settings },
] as const;

function AppSidebar() {
  const { state, setOpenMobile } = useSidebar();
  const collapsed = state === "collapsed";
  const path = useRouterState({ select: (r) => r.location.pathname });
  const isActive = (u: string) => (u === "/" ? path === "/" : path.startsWith(u));
  const { session } = useAuth();
  return (
    <Sidebar collapsible="icon" className="no-print">
      <SidebarHeader>
        <div className="flex items-center gap-2 px-1 py-1">
          <div className="grid h-8 w-8 shrink-0 place-items-center rounded-md bg-sidebar-primary text-sidebar-primary-foreground"><Wheat className="h-4 w-4" /></div>
          {!collapsed && <span className="font-semibold text-sidebar-accent-foreground">Grain Trade CRM</span>}
        </div>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              {items.map((it) => (
                <SidebarMenuItem key={it.url}>
                  <SidebarMenuButton asChild isActive={isActive(it.url)} tooltip={it.title}>
                    <Link to={it.url} onClick={() => setOpenMobile(false)}><it.icon className="h-4 w-4" /><span>{it.title}</span></Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        {!collapsed && <p className="truncate px-2 text-xs text-sidebar-foreground/70">{session?.user.email}</p>}
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton onClick={() => void supabase.auth.signOut()} tooltip="Sign out">
              <LogOut className="h-4 w-4" /><span>Sign out</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}

const quick = ["/", "/deals", "/payments", "/ledgers"];

/** Phone-only bar at the bottom: the four most used screens, and More for the full menu. */
function BottomNav() {
  const { setOpenMobile } = useSidebar();
  const path = useRouterState({ select: (r) => r.location.pathname });
  const isActive = (u: string) => (u === "/" ? path === "/" : path.startsWith(u));
  const tab = "flex min-w-0 flex-col items-center gap-0.5 px-1 py-2 text-[11px] font-medium";
  return (
    <nav aria-label="Main menu" className="no-print fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 border-t bg-card pb-[env(safe-area-inset-bottom)] md:hidden">
      {items.filter((it) => quick.includes(it.url)).map((it) => (
        <Link key={it.url} to={it.url} aria-current={isActive(it.url) ? "page" : undefined}
          className={`${tab} ${isActive(it.url) ? "text-primary" : "text-muted-foreground"}`}>
          <it.icon className="h-5 w-5 shrink-0" /><span className="truncate">{it.title}</span>
        </Link>
      ))}
      <button type="button" onClick={() => setOpenMobile(true)} className={`${tab} text-muted-foreground`}>
        <Menu className="h-5 w-5 shrink-0" /><span>More</span>
      </button>
    </nav>
  );
}

export function AppShell({ title, actions, children }: { title: string; actions?: ReactNode; children: ReactNode }) {
  const { session, loading } = useAuth();
  const [paymentOpen, setPaymentOpen] = useState(false);
  if (loading) return <div className="grid min-h-screen place-items-center text-sm text-muted-foreground">Loading…</div>;
  if (!session) return <LoginScreen />;
  return (
    <SidebarProvider>
      <div className="flex min-h-screen w-full">
        <AppSidebar />
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="no-print sticky top-0 z-10 flex h-14 items-center gap-3 border-b bg-card px-3 sm:px-5">
            <SidebarTrigger className="hidden md:inline-flex" />
            <h1 className="min-w-0 flex-1 truncate text-base font-semibold">{title}</h1>
            <div className="flex shrink-0 items-center gap-2">
              {actions}
              <RemindersBell />
              <Button size="sm" variant="outline" onClick={() => setPaymentOpen(true)} aria-label="Record payment"><Wallet className="h-4 w-4" /><span className="hidden sm:inline">Record payment</span></Button>
              <Button asChild size="sm"><Link to="/deals/new"><Plus className="h-4 w-4" /><span className="hidden sm:inline">New Deal</span></Link></Button>
            </div>
          </header>
          <main className="print-area flex-1 p-3 pb-20 sm:p-5 sm:pb-20 md:pb-5">{children}</main>
        </div>
      </div>
      <BottomNav />
      {paymentOpen && <PaymentDialog open={paymentOpen} onOpenChange={setPaymentOpen} />}
    </SidebarProvider>
  );
}
