import type { HTMLAttributes, ReactNode } from "react";
import { BlockPrivacyToggle, PrivacyScope } from "@/components/privacy/privacy";
import { cn } from "@/lib/utils";

/** `privacyId` transforma o cartão em um bloco com controle próprio de privacidade dos valores. */
export function Card({ className, privacyId, children, ...props }: HTMLAttributes<HTMLDivElement> & { privacyId?: string }) {
  const card = (
    <div className={cn("rounded-2xl border bg-card text-card-foreground shadow-sm shadow-black/[0.02]", className)} {...props}>
      {children}
    </div>
  );
  return privacyId ? <PrivacyScope id={privacyId}>{card}</PrivacyScope> : card;
}

export function CardHeader({
  title,
  description,
  action,
  privacy = false,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  /** exibe o botão de ocultar/mostrar valores do bloco (requer `privacyId` no Card) */
  privacy?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("flex items-start justify-between gap-3 px-4 pt-4 sm:px-5 sm:pt-5", className)}>
      <div className="min-w-0">
        <h2 className="text-sm font-semibold tracking-tight">{title}</h2>
        {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
      </div>
      {(action || privacy) && (
        <div className="flex shrink-0 items-center gap-2">
          {action}
          {privacy && <BlockPrivacyToggle />}
        </div>
      )}
    </div>
  );
}

export function CardBody({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("p-4 sm:p-5", className)} {...props} />;
}
