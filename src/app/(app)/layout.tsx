import { cookies } from "next/headers";
import { BottomNav, MobileTopbar, Sidebar } from "@/components/layout/nav";
import { PrivacyProvider } from "@/components/privacy/privacy";
import { parsePrivacy, PRIVACY_COOKIE } from "@/lib/privacy";
import { requireUser } from "@/lib/session";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const privacy = parsePrivacy((await cookies()).get(PRIVACY_COOKIE)?.value);
  return (
    <PrivacyProvider initial={privacy}>
      <div className="flex min-h-dvh">
        <Sidebar user={{ name: user.name, email: user.email }} />
        <div className="flex min-w-0 flex-1 flex-col">
          <MobileTopbar />
          <main className="mx-auto w-full max-w-7xl flex-1 px-4 pt-5 pb-28 sm:px-6 lg:px-8 lg:pt-8 lg:pb-10">{children}</main>
        </div>
        <BottomNav />
      </div>
    </PrivacyProvider>
  );
}
