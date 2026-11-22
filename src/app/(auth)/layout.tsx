import { BarChart3, Building2, ShieldCheck, Wallet } from "lucide-react";
import { Logo } from "@/components/layout/logo";

const FEATURES = [
  { icon: Wallet, title: "Carteiras personalizadas", text: "Ações, FIIs, renda fixa, stocks e cripto em um só lugar." },
  { icon: Building2, title: "Multicorretora", text: "Opere em várias corretoras e veja a posição consolidada." },
  { icon: BarChart3, title: "Preço médio e proventos", text: "Rentabilidade, dividendos, JCP e aluguéis calculados para você." },
  { icon: ShieldCheck, title: "Seus dados, só seus", text: "Acesso individual protegido por senha." },
];

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.1fr_1fr]">
      <section className="relative hidden overflow-hidden bg-[#0b1630] p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="pointer-events-none absolute -top-40 -left-40 h-[520px] w-[520px] rounded-full bg-[#2a78d6]/40 blur-3xl" />
        <div className="pointer-events-none absolute -right-32 -bottom-40 h-[480px] w-[480px] rounded-full bg-[#1baf7a]/30 blur-3xl" />
        <div className="relative [&_span]:text-white">
          <Logo />
        </div>
        <div className="relative max-w-lg">
          <h1 className="text-4xl leading-tight font-semibold tracking-tight">
            Todo o seu patrimônio, <span className="text-[#7cc4ff]">organizado</span> e atualizado.
          </h1>
          <ul className="mt-10 grid gap-6 sm:grid-cols-2">
            {FEATURES.map(({ icon: Icon, title, text }) => (
              <li key={title} className="space-y-2">
                <Icon className="h-5 w-5 text-[#7cc4ff]" />
                <p className="font-medium">{title}</p>
                <p className="text-sm text-white/65">{text}</p>
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-xs text-white/50">Cotações com atraso. Não é recomendação de investimento.</p>
      </section>
      <section className="flex items-center justify-center px-4 py-10 sm:px-8">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            <Logo />
          </div>
          {children}
        </div>
      </section>
    </div>
  );
}
