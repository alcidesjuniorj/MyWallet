import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@prisma/client", "bcryptjs"],
  // importação de planilhas (relatórios da B3) via server action
  experimental: { serverActions: { bodySizeLimit: "5mb" } },
  webpack: (config, { dev }) => {
    if (dev) {
      // Evita recompilações causadas por artefatos de ferramentas (logs de testes de navegador etc.)
      config.watchOptions = {
        ...config.watchOptions,
        ignored: ["**/node_modules/**", "**/.git/**", "**/.next/**", "**/.playwright-mcp/**", "**/*.log"],
      };
    }
    return config;
  },
};

export default nextConfig;
