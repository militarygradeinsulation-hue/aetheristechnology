import React, { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { normalizePublicCompanyUrl } from "../../supabase/functions/_shared/company-audit-offers";
import { signalGoldenMailbox, hasRecentMailboxAuth } from "../../supabase/functions/_shared/signal-golden-policy";
import { Helmet } from "react-helmet-async";
import { ShieldCheck, Mail, ArrowLeft, LockKeyhole } from "lucide-react";

type Status = "queued" | "delivered" | "limited" | "review";
const field="block w-full min-w-0 rounded-lg border border-white/25 bg-[#141417] px-3 py-3 text-white placeholder:text-white/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-500";
const button="w-full rounded-lg bg-[#c92b2b] px-4 py-3 font-semibold text-white hover:bg-[#ab2525] disabled:opacity-45";
const initialSite=()=>new URLSearchParams(window.location.search).get("website")||"";
const nativeOrigin=()=>window.location.origin;
export default function SignalGoldenPage(){
  const {user,session,loading}=useAuth();
  const [website,setWebsite]=useState(initialSite);
  const [email,setEmail]=useState("");
  const [otp,setOtp]=useState("");
  const [verificationSent,setVerificationSent]=useState(false);
  const [ready,setReady]=useState<boolean|null>(null);
  const [consent,setConsent]=useState(false);
  const [followUpConsent,setFollowUpConsent]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [status,setStatus]=useState<Status|null>(null);
  const [domain,setDomain]=useState("");
  const confirmed=!!user?.email_confirmed_at && !user?.is_anonymous && signalGoldenMailbox(website,user?.email||"") && hasRecentMailboxAuth(session?.access_token||"",user?.email||"");

  useEffect(()=>{
    // No OTP or report requests against an earlier endpoint without verification.
    const controller=new AbortController();
    const base=String(import.meta.env.VITE_SUPABASE_URL||"").replace(/\/$/,"");
    if(!base){setReady(false);return;}
    void fetch(base+"/functions/v1/company-leak-audit?capability=signal-golden",{
      method:"GET",signal:controller.signal,headers:{apikey:String(import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY||"")},cache:"no-store",
    }).then(async r=>setReady(r.ok&&(await r.json()).signalGolden===1)).catch(()=>setReady(false));
    return ()=>controller.abort();
  },[]);

  async function sendVerification(e:React.FormEvent){
    e.preventDefault();
    setError("");
    if(ready!==true||!signalGoldenMailbox(website,email)||!consent){
      setError("Enter a public company website and an email at that exact domain, and confirm authority.");return;
    }
    setBusy(true);
    try {
      const target=normalizePublicCompanyUrl(website);
      // The company URL alone is safe to prefill; never put email/code in URL.
      const redirectTo=nativeOrigin()+"/signal-capture/golden?website="+encodeURIComponent(target.url);
      const response=await supabase.auth.signInWithOtp({email:email.trim().toLowerCase(),options:{emailRedirectTo:redirectTo,shouldCreateUser:true}});
      if(response.error)throw response.error;
      setVerificationSent(true);
    }catch{setError("Verification couldn’t be sent. Please try again later or contact Aetheris.");}
    finally{setBusy(false);}
  }
  async function verifyCode(e:React.FormEvent){
    e.preventDefault();
    setError("");setBusy(true);
    try{
      const result=await supabase.auth.verifyOtp({email:email.trim().toLowerCase(),token:otp.trim(),type:"email"});
      if(result.error)throw result.error;
      setOtp("");
    }catch{setError("That verification code could not be confirmed. Use the latest email link or code.");}
    finally{setBusy(false);}
  }
  async function requestReport(e:React.FormEvent){
    e.preventDefault();setError("");
    if(!consent||!confirmed||ready!==true){setError("Verify your company mailbox and confirm authorization first.");return;}
    setBusy(true);
    try{
      const {data:{session}}=await supabase.auth.getSession();
      if(!session?.access_token)throw new Error("Please verify your company email again.");
      const result=await supabase.functions.invoke("company-leak-audit",{
        headers:{"Authorization":"Bearer "+session.access_token},
        body:{action:"signal-golden",website,consent:true,followUpConsent},
      });
      if(result.error||result.data?.saved!==true||!["queued","delivered","limited","review"].includes(result.data.status)) {
        throw new Error("The request could not be confirmed. Try again later.");
      }
      setStatus(result.data.status);setDomain(result.data.domain);
    }catch(e){setError(e instanceof Error?e.message:"Request could not be confirmed.");}
    finally{setBusy(false);}
  }
  const working=busy||loading||ready!==true;
  const messages:Record<Status,string>={
    queued:"Your verified request is recorded. We will email the private public-surface report appendix when the completed evidence passes the review gate.",
    delivered:"Your report appendix was emailed to your verified company address. Check your inbox.",
    limited:"Today’s automatic-report capacity is full. Your verified request is recorded for operator review. No charge or automatic retry.",
    review:"Your request is recorded, but the report or its delivery needs operator review. We have not represented it as delivered.",
  };
  return <main className="min-h-screen bg-[#080809] px-4 py-12 text-white sm:py-20">
    <Helmet><title>Golden Report | Signal Capture</title><meta name="robots" content="noindex,nofollow"/><meta name="referrer" content="no-referrer"/></Helmet>
    <div className="mx-auto max-w-xl space-y-5">
      <a href="https://businessforensics.tech/#reports" className="inline-flex gap-2 text-sm text-white/70 hover:text-white"><ArrowLeft size={16}/> Back to Aetheris Red</a>
      <p className="font-mono text-xs tracking-[0.24em] text-red-400">AETHERIS · SIGNAL CAPTURE</p>
      <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">Unlock your <span className="text-red-400">Golden Report.</span></h1>
      <p className="text-white/75">A private, no-charge business findings appendix drawn from public company evidence. Full case files stay private. No guaranteed revenue estimate, security probe, payment or account access.</p>
      {ready===false&&<p role="alert" className="rounded border border-red-500/40 bg-red-900/15 p-3 text-sm">Automatic report intake is not active yet. We will not collect or submit your email until verification is available. <a className="underline" href="https://aetheris.technology/contact">Contact Aetheris</a>.</p>}
      {ready===null&&<p role="status" className="text-sm text-white/60">Checking verified intake availability…</p>}
      {!status&&<section className="space-y-4 rounded-xl border border-red-500/30 p-5 sm:p-7">
        <label className="block text-sm font-medium" htmlFor="signal-golden-website">Company website</label>
        <input id="signal-golden-website" className={field} autoComplete="url" inputMode="url" value={website} maxLength={240} disabled={busy||verificationSent&&!confirmed}
          onChange={e=>{setWebsite(e.target.value);setVerificationSent(false);}} placeholder="yourcompany.com"/>
        <label className="flex items-start gap-2 text-sm text-white/80"><input type="checkbox" className="mt-1" checked={consent} disabled={busy} onChange={e=>setConsent(e.target.checked)}/>
          I represent this company and authorize analysis of its publicly available website. I request a transactional email with the resulting business findings.
        </label>
        <label className="flex items-start gap-2 text-sm text-white/65"><input type="checkbox" className="mt-1" checked={followUpConsent} disabled={busy} onChange={e=>setFollowUpConsent(e.target.checked)}/>Optional: Aetheris may follow up about the business findings. This is not advertising consent.</label>
        {confirmed?<form onSubmit={requestReport} className="space-y-3">
          <p className="flex items-center gap-2 text-sm text-emerald-400"><ShieldCheck size={18}/>Verified: {user?.email}</p>
          <button disabled={working||!consent} className={button} type="submit">{busy?"Recording request…":"Generate my private appendix"}</button>
        </form>:<form onSubmit={sendVerification} className="space-y-3">
          <label className="block text-sm font-medium" htmlFor="signal-golden-email">Verified company email</label>
          <input id="signal-golden-email" className={field} type="email" autoComplete="email" maxLength={254} required value={email} disabled={busy}
            onChange={e=>{setEmail(e.target.value);setVerificationSent(false);setOtp("");}} placeholder="you@yourcompany.com"/>
          <p className="text-xs text-white/60">The address must belong to the exact company domain. You control the mailbox; no report starts until you explicitly submit after verification.</p>
          <button type="submit" className={button} disabled={working||!consent||!signalGoldenMailbox(website,email)||verificationSent}>{busy?"Sending…":verificationSent?"Verification sent":"Send verification email"}</button>
        </form>}
        {!confirmed&&verificationSent&&<form onSubmit={verifyCode} className="space-y-3 rounded-lg border border-white/15 p-3">
          <p className="flex gap-2 items-center text-sm"><Mail size={18}/>Open the verification link in your email. If it contains a code, enter it here.</p>
          <label htmlFor="signal-golden-otp" className="block text-xs">Email verification code (optional)</label>
          <input id="signal-golden-otp" className={field} inputMode="numeric" autoComplete="one-time-code" value={otp} onChange={e=>setOtp(e.target.value)} maxLength={10}/>
          <button type="submit" className={button} disabled={busy||otp.trim().length<6}>Verify code</button>
        </form>}
        {error&&<p role="alert" className="rounded border border-red-400/30 p-3 text-sm text-red-200">{error}</p>}
      </section>}
      {status&&<section role="status" className="rounded-xl border border-red-500/35 bg-red-950/10 p-5 space-y-3">
        <p className="font-mono text-xs text-red-400">{domain} · {status.toUpperCase()}</p>
        <h2 className="text-2xl font-semibold">{messages[status]}</h2>
        <a className="inline-block text-red-300 underline" href="https://businessforensics.tech/">Return to Aetheris Red</a>
      </section>}
      <p className="flex gap-2 text-xs text-white/60"><LockKeyhole size={18} className="shrink-0"/>The request and full report remain private. No ad-targeting consent is requested. Contact <a className="underline" href="/contact">Aetheris</a> to request correction or deletion of your submitted information.</p>
    </div>
  </main>;
}
