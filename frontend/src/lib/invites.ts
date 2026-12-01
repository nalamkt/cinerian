import { canUseNativeShare } from "./profileShare";
import { supabase } from "./supabase";

export const PENDING_INVITE_STORAGE_KEY = "cinerian-pending-invite-code";

function getInviteOrigin() {
  if (typeof window !== "undefined" && window.location.hostname === "localhost") {
    return window.location.origin;
  }

  return "https://cinerian.app";
}

export async function createAndShareInvite(): Promise<"shared" | "copied" | "cancelled"> {
  if (!supabase) {
    throw new Error("Supabase no esta configurado.");
  }

  const { data: code, error } = await supabase.rpc("create_invite");
  if (error) {
    throw error;
  }
  if (typeof code !== "string" || !/^[0-9a-f]{32}$/.test(code)) {
    throw new Error("No se pudo crear la invitación.");
  }

  const url = `${getInviteOrigin()}/?invite=${code}`;
  const text = "Te invito a Cinerian, la app para registrar lo que viste y descubrir que mirar.";

  if (canUseNativeShare()) {
    try {
      await navigator.share({ title: "Te invito a Cinerian", text, url });
      return "shared";
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        return "cancelled";
      }
    }
  }

  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(url);
    return "copied";
  }

  window.prompt("Copia este link", url);
  return "copied";
}

export async function redeemInvite(code: string): Promise<string | null> {
  if (!supabase || !code) {
    return null;
  }

  const { data, error } = await supabase.rpc("redeem_invite", { p_code: code });

  if (error) {
    throw error;
  }

  return typeof data === "string" ? data : null;
}
