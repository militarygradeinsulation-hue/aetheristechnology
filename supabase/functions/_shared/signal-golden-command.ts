import { SIGNAL_GOLDEN_SOURCE } from "./signal-golden-policy.ts";
type LeadStatus = "queued" | "delivered" | "limited" | "review";
export async function sendSignalGoldenLead(lead: { id: string; email: string; domain: string; status: LeadStatus; followUpConsent: boolean }): Promise<boolean> {
  const secret = Deno.env.get("COMMAND_INTAKE_SECRET");
  if (!secret || secret.length < 32) return false;
  try {
    const raw = JSON.stringify({
      source: "golden", kind: "signal.lead", key: `${SIGNAL_GOLDEN_SOURCE}:${lead.id}`,
      title: "Golden Report · Signal Capture", email: lead.email, organization: lead.domain,
      status: lead.status, followUpConsent: lead.followUpConsent,
      summary: "Verified company mailbox requested the Golden Report's public business findings appendix.",
    });
    const at=String(Date.now()), enc=new TextEncoder();
    const key=await crypto.subtle.importKey("raw",enc.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
    const bytes=new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(at+"."+raw)));
    const sig=[...bytes].map(b=>b.toString(16).padStart(2,"0")).join("");
    const res=await fetch("https://aetheriscommand.lovable.app/api/aetheris-systems",{
      method:"POST",redirect:"error",signal:AbortSignal.timeout(4000),body:raw,
      headers:{"Content-Type":"application/json","x-aetheris-timestamp":at,"x-aetheris-signature":sig},
    });
    return res.ok;
  } catch { return false; }
}
