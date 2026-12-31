// Public company assessment gateway. Never returns the Golden Report, its ID,
// internal findings, or the raw answers from a different visitor.
// Full forensic jobs are triggered once per domain, limited at the database.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { deliverLeakAuditSubmission } from '../_shared/deliver-leak-audit.ts';
import { SIGNAL_GOLDEN_SOURCE, SIGNAL_GOLDEN_ENGINE, signalGoldenTarget, signalSubmissionId, hasRecentMailboxAuth } from '../_shared/signal-golden-policy.ts';
import { sendSignalGoldenLead } from '../_shared/signal-golden-command.ts';
import { shouldStartCompanyReport } from '../_shared/leak-audit-appendix.ts';
import {
  AUDIT_ENGINE_VERSION, AUDIT_OPTIONS, evaluateCompanyAudit, modelCompanyAuditExposure,
  normalizePublicCompanyUrl, validateAuditAnswers,
} from "../_shared/company-audit-offers.ts";

const CORS = {
  ...corsHeaders,
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Cache-Control":"no-store",
  "Content-Type": "application/json; charset=utf-8",
};
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: CORS });
const str = (v: unknown, max: number) => typeof v === "string" ? v.trim().slice(0, max) : "";
const validBands = new Set(["sub_500k","500k_1m","1m_3m","3m_10m","10m_plus"]);

const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
const url = Deno.env.get("SUPABASE_URL") || "";
const sb = createClient(url, service, { auth: { persistSession: false } });

async function ipDigest(req: Request): Promise<string> {
  // Only used for best-effort rate limiting; never persisted in plaintext.
  const ip = req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for")?.split(",")[0] || "unknown";
  const bytes = new TextEncoder().encode(service + ":" + ip);
  const result = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(result)].map(x => x.toString(16).padStart(2,"0")).join("");
}

// Service-role only queue; callers must first verify the requesting mailbox.
async function queuePrivateGolden(caseId: string, domain: string, websiteUrl: string, companyName: string) {
  // Reusing a completed or in-flight report consumes no new paid scan budget.
  const { data: prior, error: priorError } = await sb.from('forensic_scans')
    .select('id, target_url, status').in('status', ['completed', 'queued', 'running'])
    .ilike('target_url', `%${domain}%`).order('created_at', { ascending: false }).limit(100);
  if (priorError) throw priorError;
  const reusable = (prior || []).find(scan => {
    try { return normalizePublicCompanyUrl(scan.target_url).domain === domain; } catch { return false; }
  });
  if (reusable) {
    await sb.from('aetheris_company_audit_cases').update({ private_scan_id: reusable.id, scan_status: 'reused' })
      .eq('id', caseId).eq('scan_status', 'pending');

    return;
  }
  if (!Deno.env.get("FIRECRAWL_API_KEY") || !Deno.env.get("LOVABLE_API_KEY")) {
    // The public intake cannot use direct-fetch fallbacks against arbitrary targets.
    await sb.from("aetheris_company_audit_cases").update({scan_status:"failed",updated_at:new Date().toISOString()})
      .eq("id",caseId).eq("scan_status","pending");
    return;
  }
  // Never dispatch against an older scanner that lacks the public-only mode.
  try {
    const ready=await fetch(url+"/functions/v1/forensic-scan-all?capability=signal-golden-private",{
      method:"GET",redirect:"error",signal:AbortSignal.timeout(4000),
      headers:{"Authorization":"Bearer "+service,"apikey":service}});
    if (!ready.ok || (await ready.json()).signalGoldenPrivate!==1) throw new Error("Scanner capability unavailable");
  } catch {
    await sb.from("aetheris_company_audit_cases").update({scan_status:"failed",updated_at:new Date().toISOString()})
      .eq("id",caseId).eq("scan_status","pending");
    return;
  }
  // Atomic claim in Postgres prevents duplicate starts and enforces daily cost cap.
  const { data: claimed, error: claimError } = await sb.rpc("claim_private_company_golden", { p_case_id: caseId });
  if (claimError) {
    console.error("claim private golden failed", claimError.message);
    throw new Error("Automatic scan capacity could not be confirmed.");
  }
  if (claimed !== true) return;
  try {
    const res = await fetch(url + "/functions/v1/forensic-scan-all", {
      method: "POST",
      headers: {
        "Authorization": "Bearer " + service,
        "apikey": service,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ url: websiteUrl, company: domain, private_intake: true }),
      signal: AbortSignal.timeout(20000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.scan_id) throw new Error("private scanner rejected dispatch");
    const { error } = await sb.from("aetheris_company_audit_cases").update({
      private_scan_id: data.scan_id,
      scan_status: data.reused ? "reused" : "queued",
      updated_at: new Date().toISOString(),
    }).eq("id", caseId).eq("domain", domain);
    if (error) throw error;
    // Reuse may finish before the scanner's completion hook ever runs.

  } catch (e) {
    console.error("private Golden dispatch failed", e instanceof Error ? e.message : e);
    await sb.from("aetheris_company_audit_cases").update({
      scan_status: "failed", updated_at: new Date().toISOString(),
    }).eq("id", caseId).eq("scan_status", "dispatching");
  }
}


async function handleSignalGolden(req: Request, body: Record<string,unknown>) {
  const bearer = /^Bearer (\S+)$/i.exec(req.headers.get("authorization") || "")?.[1];
  if (!bearer) return json({error:"Verify your company email first."},401);
  const {data: auth, error: authError}=await sb.auth.getUser(bearer);
  if (authError || !auth.user || !auth.user.email_confirmed_at || auth.user.is_anonymous || !hasRecentMailboxAuth(bearer, auth.user.email||""))
    return json({error:"Verify your company email first."},401);
  let t: ReturnType<typeof signalGoldenTarget>;
  try { t=signalGoldenTarget(body.website,auth.user,body.consent); }
  catch { return json({error:"Use a valid public company website and verified email at the same domain. Confirm your authorization."},422); }
  let followUpConsent=body.followUpConsent===true;
  const dayAgo=new Date(Date.now()-86400000).toISOString();
  const id=await signalSubmissionId(service,t.domain,t.email);
  const ipHash=await ipDigest(req);
  const {data: existingSubmission,error: existingError}=await sb.from("aetheris_company_audit_submissions")
    .select("id,case_id,submission_answers").eq("id",id).maybeSingle();
  if (existingError) throw existingError;
  if (!existingSubmission) {
    const {count,error}=await sb.from("aetheris_company_audit_submissions")
      .select("id",{count:"exact",head:true}).eq("ip_hash",ipHash).gte("created_at",dayAgo);
    if (error) throw error;
    if ((count??0)>=8) return json({error:"Daily request limit reached. Try again tomorrow."},429);
  }
  // No questionnaire was submitted: mark this as a URL-only case, not a fake
  // health score or revenue assessment. A subsequent genuine questionnaire
  // may establish the first canonical baseline.
  const baseline={domain:t.domain,website_url:t.url,company_name:t.domain,revenue_band:"not_provided",
    baseline_answers:{},recommendations:[],offer_snapshot:AUDIT_OPTIONS,engine_version:SIGNAL_GOLDEN_ENGINE,scan_status:"pending"};
  const {error: caseError}=await sb.from("aetheris_company_audit_cases")
    .upsert(baseline,{onConflict:"domain",ignoreDuplicates:true});
  if (caseError) throw caseError;
  const {data: companyCase,error:readError}=await sb.from("aetheris_company_audit_cases")
    .select("id,domain,website_url,scan_status,private_scan_id").eq("domain",t.domain).single();
  if (readError || !companyCase) throw readError || new Error("Case unavailable");
  if (!existingSubmission) {
    const {count,error}=await sb.from("aetheris_company_audit_submissions")
      .select("id",{count:"exact",head:true}).eq("case_id",companyCase.id)
      .eq("submission_answers->>source",SIGNAL_GOLDEN_SOURCE).gte("created_at", dayAgo);
    if (error) throw error;
    if ((count??0)>=20) return json({error:"Daily company request limit reached. Contact Aetheris."},429);
  }
  const marker={source:SIGNAL_GOLDEN_SOURCE,verified:true,authorized:true,user_id:t.userId,
    verified_at:new Date().toISOString(),follow_up_consent:followUpConsent};
  // Unique opaque id ensures repeat submissions cannot dispatch or send again.
  const {error:saveError}=await sb.from("aetheris_company_audit_submissions")
    .upsert({id,case_id:companyCase.id,contact_email:t.email,submission_answers:marker,ip_hash:ipHash},
      {onConflict:"id",ignoreDuplicates:true});
  if (saveError) throw saveError;
  const {data: storedSubmission,error: storedError}=await sb.from("aetheris_company_audit_submissions")
    .select("submission_answers").eq("id",id).single();
  if (storedError || !storedSubmission) throw storedError || new Error("Verified request could not be confirmed");
  followUpConsent=storedSubmission.submission_answers?.follow_up_consent===true;
  // Existing lead inbox. Integer score column is required; score_available=false
  // explicitly distinguishes a non-assessment lead so no score is presented.
  const {error: leadError}=await sb.from("assessment_leads").upsert({id,email:t.email,company:t.domain,score:0,
    answers:{source:SIGNAL_GOLDEN_SOURCE,domain:t.domain,case_id:companyCase.id,
      score_available:false,verified:true,follow_up_consent:followUpConsent}},
    {onConflict:"id",ignoreDuplicates:true});
  if (leadError) {
    console.error("Signal Capture lead mirror failed",leadError.code);
    return json({error:"Your private request is retained, but lead intake could not be confirmed. Please retry."},503);
  }
  let status: "queued"|"delivered"|"limited"|"review"="queued";
  if (["limited","failed"].includes(companyCase.scan_status)) status=companyCase.scan_status==="limited"?"limited":"review";
  if (shouldStartCompanyReport(companyCase.scan_status,companyCase.private_scan_id)) {
    await queuePrivateGolden(companyCase.id,t.domain,t.url,t.domain);
    const {data: latest,error:latestError}=await sb.from("aetheris_company_audit_cases").select("scan_status").eq("id",companyCase.id).single();
    if (latestError) status="review";
    else if (latest?.scan_status==="limited") status="limited";
    else if (latest?.scan_status==="failed") status="review";
  }
  try {
    const delivery=await deliverLeakAuditSubmission(id);
    if (delivery.status==="sent") status="delivered";
    if (["suppressed","review"].includes(delivery.status)) status="review";
  } catch { status="review"; }
  const commandSynced=await sendSignalGoldenLead({id,email:t.email,domain:t.domain,status,followUpConsent});
  await sb.from("assessment_leads").update({answers:{source:SIGNAL_GOLDEN_SOURCE,domain:t.domain,case_id:companyCase.id,
    score_available:false,verified:true,follow_up_consent:followUpConsent,status,command_synced:commandSynced}}).eq("id",id);
  return json({saved:true,status,commandSynced,domain:t.domain,reused:!!existingSubmission,
    message: status==="delivered" ? "Your appendix was emailed." :
      status==="limited" ? "Daily automatic scan capacity is reserved; your request is recorded for review." :
      status==="review" ? "Your request is recorded. Aetheris needs to review the report or delivery." :
      "Your request is recorded. The appendix is emailed when the compiled public findings are ready."});
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  if (req.method === "GET" && new URL(req.url).searchParams.get("capability")==="signal-golden") {
    // Readiness version probe only; never sends email or scans.
    return json({signalGolden:1});
  }
  if (req.method !== "POST") return json({ error: "Method not supported" }, 405);
  try {
    if (!service || !url) return json({ error: "Assessment is being configured." }, 503);
    const len=Number(req.headers.get("content-length")||0);
    if (len>8192) return json({error:"Request too large"},413);
    const raw=await req.text();
    if (raw.length>8192) return json({error:"Request too large"},413);
    let body: any;
    try {body=JSON.parse(raw);} catch {body=null;}
    if (!body || typeof body !== "object") return json({ error: "Invalid assessment." }, 400);
    if (body.action === "signal-golden") return await handleSignalGolden(req,body);
    const companyUrl = normalizePublicCompanyUrl(body.website);
    const companyName = str(body.company, 120) || companyUrl.domain;
    const name = str(body.name, 120);
    const email = str(body.email, 254).toLowerCase();
    const revenueBand = str(body.revenueBand, 24);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !validBands.has(revenueBand) ||
        !validateAuditAnswers(body.answers)) {
      return json({ error: "Enter your company website, email, revenue band and all 14 answers." }, 400);
    }
    const ipHash = await ipDigest(req);
    const yesterday = new Date(Date.now() - 86400000).toISOString();
    const { count, error: countError } = await sb.from("aetheris_company_audit_submissions")
      .select("id", { count: "exact", head: true }).eq("ip_hash", ipHash).gte("created_at", yesterday);
    if (countError) throw countError;
    if ((count ?? 0) >= 8) return json({ error: "Daily assessment limit reached. Try again tomorrow." }, 429);

    // The FIRST completed questionnaire is the canonical company baseline.
    // Later questionnaires for the same normalized host get precisely the same
    // findings and frozen prices, even if their input answers differ.
    const { data: existing, error: readError } = await sb.from("aetheris_company_audit_cases")
      .select("id, company_name, domain, revenue_band, baseline_answers, recommendations, offer_snapshot, scan_status, engine_version")
      .eq("domain", companyUrl.domain).maybeSingle();
    if (readError) throw readError;
    let companyCase = existing;
    if (companyCase?.engine_version === SIGNAL_GOLDEN_ENGINE) {
      const {data: promoted,error: promoteError}=await sb.from("aetheris_company_audit_cases")
        .update({company_name:companyName,revenue_band:revenueBand,baseline_answers:body.answers,
          recommendations:evaluateCompanyAudit(body.answers),offer_snapshot:AUDIT_OPTIONS,engine_version:AUDIT_ENGINE_VERSION})
        .eq("id",companyCase.id).eq("engine_version",SIGNAL_GOLDEN_ENGINE)
        .select("id, company_name, domain, revenue_band, baseline_answers, recommendations, offer_snapshot, scan_status, engine_version").maybeSingle();
      if (promoteError) throw promoteError;
      if (promoted) companyCase=promoted;
      else {
        const {data,error}=await sb.from("aetheris_company_audit_cases").select("id, company_name, domain, revenue_band, baseline_answers, recommendations, offer_snapshot, scan_status, engine_version").eq("id",companyCase.id).single();
        if (error) throw error;
        companyCase=data;
      }
    }
    if (!companyCase) {
      const baseline = {
        domain: companyUrl.domain, website_url: companyUrl.url,
        company_name: companyName, revenue_band: revenueBand,
        baseline_answers: body.answers,
        recommendations: evaluateCompanyAudit(body.answers),
        offer_snapshot: AUDIT_OPTIONS,
        engine_version: AUDIT_ENGINE_VERSION, scan_status: "pending",
      };
      const { data: created, error: createError } = await sb.from("aetheris_company_audit_cases")
        .insert(baseline).select("id, company_name, domain, revenue_band, baseline_answers, recommendations, offer_snapshot, scan_status, engine_version").single();
      if (createError && createError.code !== "23505") throw createError;
      if (created) companyCase = created;
      else {
        const { data: winner, error: winnerError } = await sb.from("aetheris_company_audit_cases")
          .select("id, company_name, domain, revenue_band, baseline_answers, recommendations, offer_snapshot, scan_status, engine_version")
          .eq("domain", companyUrl.domain).single();
        if (winnerError) throw winnerError;
        companyCase = winner;
      }
    }
    if (!companyCase) throw new Error('Company request not saved');

    const { data: submission, error: submissionError } = await sb.from("aetheris_company_audit_submissions").insert({
      case_id: companyCase.id, contact_name: name || null, contact_email: email,
      submission_answers: body.answers, ip_hash: ipHash,
    }).select('id').single();
    if (submissionError) throw submissionError;
    if (!submission) throw new Error('Assessment was not saved');

    // Keep the established admin lead surfaces and admin assistant in sync.
    // assessment_leads is the historical inbox used for public assessments.
    const visitorModel = modelCompanyAuditExposure(body.answers, revenueBand);
    const { error: legacyLeadError } = await sb.from("assessment_leads").insert({
      email,
      name: name || null,
      company: companyName || companyCase.company_name || null,
      score: visitorModel.healthScore,
      answers: {
        source: "free_leak_check",
        domain: companyUrl.domain,
        case_id: companyCase.id,
        revenue_band: revenueBand,
        exposure: visitorModel,
        responses: body.answers,
      },
    });
    if (legacyLeadError) console.error("assessment lead mirror failed", legacyLeadError.message);

    // The legacy questionnaire captures a self assessment only. It cannot
    // start a report or disclose findings without the verified mailbox flow.
    const deliveryStatus = "email_verification_required";
    return json({
      company: companyUrl.domain, domain: companyUrl.domain,
      repeated: !!existing, engineVersion: AUDIT_ENGINE_VERSION,
      recommendations: companyCase.recommendations,
      options: companyCase.offer_snapshot,
      saved: true,
      deliveryStatus,
      message: 'Your self-assessment is saved. Verify your company email to request the private public-surface appendix.',
    });
  } catch (e) {
    console.error("company audit error", e instanceof Error ? e.message : e);
    return json({ error: "Unable to save assessment right now. Please try again or contact Aetheris." }, 500);
  }
});
