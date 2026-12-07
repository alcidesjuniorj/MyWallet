/** Estado de privacidade dos valores (compartilhado entre servidor e cliente). */
export interface PrivacyState {
  /** geral: ocultar todos os valores */
  hideAll: boolean;
  /** exceções por bloco: true = oculto, false = visível */
  blocks: Record<string, boolean>;
}

export const PRIVACY_COOKIE = "mw_privacy";

export const DEFAULT_PRIVACY: PrivacyState = { hideAll: false, blocks: {} };

/** Lê o cookie de privacidade com tolerância a valores inválidos. */
export function parsePrivacy(raw: string | undefined): PrivacyState {
  if (!raw) return DEFAULT_PRIVACY;
  try {
    const v = JSON.parse(decodeURIComponent(raw)) as Partial<PrivacyState>;
    const blocks: Record<string, boolean> = {};
    if (v.blocks && typeof v.blocks === "object")
      for (const [k, b] of Object.entries(v.blocks)) if (typeof b === "boolean" && k.length <= 60) blocks[k] = b;
    return { hideAll: v.hideAll === true, blocks };
  } catch {
    return DEFAULT_PRIVACY;
  }
}

export const ASSETS_VIEW_COOKIE = "mw_assets_view";
export type AssetsView = "list" | "cards";
export const parseAssetsView = (raw: string | undefined): AssetsView => (raw === "cards" ? "cards" : "list");
