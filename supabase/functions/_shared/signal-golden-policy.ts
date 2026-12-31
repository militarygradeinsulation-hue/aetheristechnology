import { normalizePublicCompanyUrl } from "./company-audit-offers.ts";

export const SIGNAL_GOLDEN_SOURCE = "signal_golden";
export const SIGNAL_GOLDEN_ENGINE = "signal-golden-v1";
const freeMail = new Set(["gmail.com","googlemail.com","outlook.com","hotmail.com","live.com","msn.com","yahoo.com","ymail.com","icloud.com","me.com","aol.com","proton.me","protonmail.com","mail.com","gmx.com"]);
export type SignalGoldenIdentity = { id: string; email?: string; email_confirmed_at?: string; is_anonymous?: boolean };
/** Mailbox control + an explicit representation of authority. No guessed domains. */
export function signalGoldenTarget(website: unknown, user: SignalGoldenIdentity | null, consent: unknown) {
  const target = normalizePublicCompanyUrl(website);
  const email = String(user?.email ?? "").trim().toLowerCase();
  const parts = email.split("@");
  if (!user?.id || user.is_anonymous || !user.email_confirmed_at || parts.length !== 2 ||
      !parts[0] || parts[1] !== target.domain || freeMail.has(parts[1]) || consent !== true) {
    throw new Error("A verified email at this exact company domain and your authorization are required.");
  }
  return { ...target, email, userId: user.id };
}
export function signalGoldenMailbox(website: unknown, email: string): boolean {
  try {
    const target = normalizePublicCompanyUrl(website);
    const parts = email.trim().toLowerCase().split("@");
    return parts.length === 2 && !!parts[0] && parts[1] === target.domain && !freeMail.has(parts[1]);
  } catch { return false; }
}
export function verifiedSignalSubmission(marker: unknown, email: string, domain: string): boolean {
  if (!marker || typeof marker !== "object" || Array.isArray(marker)) return false;
  const m = marker as Record<string,unknown>;
  return m.source === SIGNAL_GOLDEN_SOURCE && m.verified === true && m.authorized === true &&
    typeof m.user_id === "string" && !!m.user_id && typeof m.verified_at === "string" &&
    Number.isFinite(Date.parse(m.verified_at)) && signalGoldenMailbox(domain, email);
}
export async function signalSubmissionId(serviceKey: string, domain: string, email: string): Promise<string> {
  if (!serviceKey) throw new Error("Missing server identity");
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(serviceKey), {name:"HMAC", hash:"SHA-256"}, false, ["sign"]);
  const bytes = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode("signal-golden:v1:"+domain+":"+email)));
  // Stable opaque v4-format UUID; unique key prevents double submission on concurrent requests.
  const raw = [...bytes.slice(0,16)].map(b => b.toString(16).padStart(2,"0")).join("");
  return `${raw.slice(0,8)}-${raw.slice(8,12)}-4${raw.slice(13,16)}-8${raw.slice(17,20)}-${raw.slice(20,32)}`;
}

/** Inspect the AMR only after the backend Auth server validated the JWT.
 * UI uses the same predicate as a presentation hint, never as authorization.
 * A fresh OTP/magic-link session must be for email, not a phone-only account.
 */
export function hasRecentMailboxAuth(token: string, email: string, now=Math.floor(Date.now()/1000)): boolean {
  try {
    const payload=token.split(".")[1];
    if(!payload)return false;
    const normalized=payload.replace(/-/g,"+").replace(/_/g,"/");
    const claims=JSON.parse(atob(normalized+"=".repeat((4-normalized.length%4)%4)));
    if (claims.email?.toLowerCase()!==email.trim().toLowerCase() || claims.phone || claims.role!=="authenticated" ||
        !Array.isArray(claims.amr) || claims.is_anonymous===true) return false;
    return claims.amr.some((item:unknown)=>{
      if (!item || typeof item!=="object")return false;
      const marker=item as Record<string,unknown>;
      return ["otp","magiclink"].includes(String(marker.method)) && typeof marker.timestamp==="number" &&
        marker.timestamp<=now+30 && marker.timestamp>=now-3600;
    });
  }catch{return false;}
}
