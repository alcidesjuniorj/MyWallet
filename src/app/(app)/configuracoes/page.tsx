import type { Metadata } from "next";
import { LogOut } from "lucide-react";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/misc";
import { requireUser } from "@/lib/session";
import { logoutAction } from "@/server/actions/auth";
import { PasswordForm, ProfileForm } from "./forms";

export const metadata: Metadata = { title: "Configurações" };

export default async function SettingsPage() {
  const user = await requireUser();
  return (
    <>
      <PageHeader title="Configurações" />
      <div className="grid max-w-3xl gap-4 sm:gap-6">
        <Card>
          <CardHeader title="Perfil" description={user.email} />
          <CardBody>
            <ProfileForm name={user.name} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Aparência" description="Tema claro, escuro ou seguir o sistema" />
          <CardBody>
            <ThemeToggle />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Segurança" description="Altere sua senha de acesso" />
          <CardBody>
            <PasswordForm />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Fontes de dados" />
          <CardBody className="space-y-2 text-sm text-muted-foreground">
            <p>
              <strong className="text-foreground">B3, stocks e cripto:</strong> Yahoo Finance (e brapi.dev quando <code>BRAPI_TOKEN</code> está configurado). Cripto
              também via CoinGecko.
            </p>
            <p>
              <strong className="text-foreground">Câmbio USD/BRL:</strong> AwesomeAPI. <strong className="text-foreground">CDI, SELIC e IPCA:</strong> Banco Central (SGS).
            </p>
            <p>Cotações podem ter atraso de até 15 minutos e são atualizadas automaticamente ao abrir o painel. Não constitui recomendação de investimento.</p>
          </CardBody>
        </Card>
        <form action={logoutAction} className="lg:hidden">
          <Button type="submit" variant="outline" className="w-full">
            <LogOut className="h-4 w-4" /> Sair
          </Button>
        </form>
      </div>
    </>
  );
}
