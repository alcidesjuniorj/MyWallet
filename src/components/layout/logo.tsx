import Link from "next/link";

export function Logo() {
  return (
    <Link href="/dashboard" className="flex items-center gap-2" aria-label="MyWallet — início">
      <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-[#2a78d6] to-[#1baf7a] text-white shadow-sm">
        <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M3 17l5-5 4 4 8-8" />
          <path d="M15 8h5v5" />
        </svg>
      </span>
      <span className="text-[15px] font-semibold tracking-tight">
        My<span className="text-primary">Wallet</span>
      </span>
    </Link>
  );
}
