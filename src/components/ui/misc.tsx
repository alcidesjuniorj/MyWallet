import type { ReactNode } from "react";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import type { AssetClass } from "@prisma/client";
import { Sensitive } from "@/components/privacy/privacy";
import { ASSET_CLASS_COLOR, ASSET_CLASS_LABEL } from "@/lib/constants";
import { percent, signedMoney, toneOf } from "@/lib/format";
import { cn } from "@/lib/utils";

export function Badge({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground", className)}>
      {children}
    </span>
  );
}

export function ClassBadge({ assetClass }: { assetClass: AssetClass }) {
  return (
    <Badge>
      <span className="h-2 w-2 rounded-full" style={{ background: ASSET_CLASS_COLOR[assetClass] }} aria-hidden />
      {ASSET_CLASS_LABEL[assetClass]}
    </Badge>
  );
}

const toneClass = { pos: "text-positive", neg: "text-negative", neutral: "text-muted-foreground" };

/** Variação com ícone + sinal (nunca só a cor). */
export function Delta({
  value,
  kind = "percent",
  currency = "BRL",
  className,
  icon = true,
}: {
  value: number | null | undefined;
  kind?: "percent" | "money";
  currency?: string;
  className?: string;
  icon?: boolean;
}) {
  if (value === null || value === undefined || Number.isNaN(value)) return <span className="text-muted-foreground">—</span>;
  const tone = toneOf(value);
  const Icon = tone === "pos" ? ArrowUpRight : tone === "neg" ? ArrowDownRight : Minus;
  return (
    <span className={cn("num inline-flex items-center gap-0.5 font-medium", toneClass[tone], className)}>
      {icon && <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />}
      {kind === "percent" ? percent(value, { sign: true }) : <Sensitive>{signedMoney(value, currency)}</Sensitive>}
    </span>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: ReactNode;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center px-6 py-12 text-center", className)}>
      {icon && <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-primary-soft text-primary">{icon}</div>}
      <h3 className="text-base font-semibold">{title}</h3>
      {description && <p className="mt-1 max-w-sm text-sm text-muted-foreground">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-5 flex flex-col gap-3 sm:mb-6 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function AssetAvatar({ ticker, assetClass, size = 36 }: { ticker: string; assetClass: AssetClass; size?: number }) {
  return (
    <span
      className="flex shrink-0 items-center justify-center rounded-xl text-[10px] font-bold tracking-tight text-white"
      style={{ width: size, height: size, background: ASSET_CLASS_COLOR[assetClass] }}
      aria-hidden
    >
      {ticker.slice(0, 4)}
    </span>
  );
}
