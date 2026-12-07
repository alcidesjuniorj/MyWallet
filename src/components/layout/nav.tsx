"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowLeftRight, Building2, Coins, LayoutDashboard, LogOut, Plus, Settings, Wallet } from "lucide-react";
import { logoutAction } from "@/server/actions/auth";
import { cn } from "@/lib/utils";
import { PrivacyToggleAll } from "@/components/privacy/privacy";
import { ThemeToggle } from "./theme-toggle";
import { Logo } from "./logo";

const NAV = [
  { href: "/dashboard", label: "Visão geral", short: "Início", icon: LayoutDashboard },
  { href: "/carteiras", label: "Carteiras", short: "Carteiras", icon: Wallet },
  { href: "/operacoes", label: "Operações", short: "Operações", icon: ArrowLeftRight },
  { href: "/ativos", label: "Ativos", short: "Ativos", icon: Coins },
  { href: "/corretoras", label: "Corretoras", short: "Corretoras", icon: Building2 },
  { href: "/configuracoes", label: "Configurações", short: "Ajustes", icon: Settings },
];

const isActive = (path: string, href: string) => path === href || path.startsWith(`${href}/`);

export function Sidebar({ user }: { user: { name: string; email: string } }) {
  const path = usePathname();
  return (
    <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col border-r bg-card/60 px-3 py-5 backdrop-blur lg:flex">
      <div className="px-3">
        <Logo />
      </div>
      <Link
        href="/operacoes/nova"
        className="mx-1 mt-6 flex h-10 items-center justify-center gap-2 rounded-xl bg-primary text-sm font-medium text-primary-foreground shadow-sm shadow-primary/25 transition hover:brightness-110"
      >
        <Plus className="h-4 w-4" /> Nova operação
      </Link>
      <nav className="mt-6 flex-1 space-y-1" aria-label="Principal">
        {NAV.map(({ href, label, icon: Icon }) => {
          const active = isActive(path, href) && !(href === "/operacoes" && path === "/operacoes/nova");
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-colors",
                active ? "bg-primary-soft text-primary" : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              <Icon className="h-[18px] w-[18px]" />
              {label}
            </Link>
          );
        })}
      </nav>
      <div className="space-y-3 border-t px-1 pt-4">
        <PrivacyToggleAll variant="row" className="-my-1" />
        <ThemeToggle />
        <div className="flex items-center gap-3 px-2">
          <div className="flex h-9 w-9 items-center justify-center rounded-full bg-primary-soft text-sm font-semibold text-primary">
            {user.name.slice(0, 1).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{user.name}</p>
            <p className="truncate text-xs text-muted-foreground">{user.email}</p>
          </div>
          <form action={logoutAction}>
            <button className="rounded-lg p-2 text-muted-foreground hover:bg-muted hover:text-foreground" aria-label="Sair" title="Sair">
              <LogOut className="h-4 w-4" />
            </button>
          </form>
        </div>
      </div>
    </aside>
  );
}

export function MobileTopbar() {
  return (
    <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b bg-background/80 px-4 backdrop-blur-lg lg:hidden pt-[env(safe-area-inset-top)]">
      <Logo />
      <div className="flex items-center gap-1">
        <PrivacyToggleAll />
        <ThemeToggle compact />
        <Link href="/configuracoes" className="rounded-xl p-2 text-muted-foreground hover:bg-muted" aria-label="Configurações">
          <Settings className="h-5 w-5" />
        </Link>
      </div>
    </header>
  );
}

const MOBILE = [NAV[0], NAV[1], null, NAV[2], NAV[3]];

export function BottomNav() {
  const path = usePathname();
  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-40 border-t bg-card/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-lg lg:hidden"
      aria-label="Navegação"
    >
      <div className="mx-auto grid h-16 max-w-md grid-cols-5 items-center">
        {MOBILE.map((item) => {
          if (!item)
            return (
              <div key="fab" className="flex justify-center">
                <Link
                  href="/operacoes/nova"
                  className="-mt-7 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-lg shadow-primary/30 ring-4 ring-background transition active:scale-95"
                  aria-label="Nova operação"
                >
                  <Plus className="h-6 w-6" />
                </Link>
              </div>
            );
          const active = isActive(path, item.href) && !(item.href === "/operacoes" && path === "/operacoes/nova");
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex flex-col items-center gap-0.5 py-1 text-[10px] font-medium",
                active ? "text-primary" : "text-muted-foreground",
              )}
            >
              <Icon className="h-5 w-5" />
              {item.short}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
