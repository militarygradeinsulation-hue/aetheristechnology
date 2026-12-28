/**
 * Commercial Vulnerability Intelligence. Unpriced decision support from
 * the existing scan only. Never use private CRM or contact records, never
 * infer verified lost customers, and never add client value to the leak ledger.
 */
type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => v && typeof v === "object" && !Array.isArray(v) ? v as Obj : {};
const list = (v: unknown): unknown[] => Array.isArray(v) ? v : [];
const normalize = (v: string) => v.replace(/\s+/g, " ").trim();
const safe = (s: string) => !/(?:[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?:api[-_ ]?key|secret|password|bearer|access[-_ ]?token)\s*[:=]|[A-Za-z0-9_-]{40,})/i.test(s);
const txt = (v: unknown, max = 500) => typeof v === "string" && safe(v) ? normalize(v).slice(0, max) : "";
const sourceNames = ["Public website copy", "Website scan", "Friction audit", "Brand copy audit"] as const;
type Source = typeof sourceNames[number];
export type CommercialEvidence = { source: Source; excerpt: string; target: string };
export type CommercialIntelligence = {
  status: "Evidence-linked hypothesis" | "Insufficient evidence";
  ideal_client: string;
  client_evidence: CommercialEvidence | null;
  commercial_goal: string;
  buying_criteria: string;
  client_value: { status: "Published price; client value unverified" | "Illustrative client-value scenario" | "Not established";
    basis: string; amount_low: number | null; amount_high: number | null; evidence: CommercialEvidence | null };
  barriers: { finding: string; impact: string; next_step: string; evidence: CommercialEvidence }[];
  outreach_role: string;
  outreach_question: string;
};
const unknownClient = "Ideal client not established from the available public evidence.";
const unknownValue = "Confirm average signed contract or order value, purchase frequency, and gross margin with the company. No client-value estimate is supported.";
const defaultQuestion = "Which customer segment and average contract value are the priority for your business?";
function cleanTarget(target: string) {
  try { const u = new URL(target); return /^https?:$/.test(u.protocol) ? u.origin + u.pathname : ""; } catch { return ""; }
}
function serialize(v: unknown) { try { return JSON.stringify(v ?? "").slice(0, 100000); } catch { return ""; } }
function publicCopy(findings: Obj) {
  const scrape = obj(findings.firecrawl_scrape);
  const data = obj(scrape.data);
  return ([data.markdown, scrape.markdown].find(v => typeof v === "string" && v.trim()) as string | undefined) ?? "";
}

export const COMMERCIAL_INTELLIGENCE_PROMPT = `
Add a "commercial_intelligence" object to the SAME JSON response. Public company evidence only; never use private CRM, personal details, secrets, or unsupported claims.
{
 "ideal_client": "<specific customer segment inferred from explicit site copy; empty if unknown>",
 "client_evidence": {"source":"Public website copy","excerpt":"<exact contiguous quote in saved website markdown>"},
 "commercial_goal": "<likely commercial objective, conditional>",
 "buying_criteria": "<likely buyer decision criteria, conditional>",
 "pricing_evidence": {"source":"Public website copy","excerpt":"<exact published USD offer price, including unit or scope>"},
 "pricing_basis":"<offer and its scope; not actual average contract>",
 "units_low": <integer, 1 if one purchase>,
 "units_high": <integer, 1 if one purchase>,
 "barriers":[{"finding":"<specific observed public issue or detector signal>","impact":"<how it may hinder this ideal customer's choice; do not claim actual losses>","next_step":"<practical verification or fix>","evidence":{"source":"Public website copy OR Website scan OR Friction audit OR Brand copy audit","excerpt":"<exact short substring from corresponding raw finding>"}}],
 "outreach_role":"<relevant company function or job role, never a person's name>",
 "outreach_question":"<one helpful, specific question testing the commercial implication>"
}
Return at most 3 barriers, strongest commercial relevance first. Treat scanner outputs as signals, not proof. Use blank fields when unsupported, never fabricate an ideal client, estimate, price, quote, or lost sale. Only use a printed USD price with its actual unit, and if modeling multiple purchases state that quantity is an assumption; never infer lifetime value without retention data. Do not put client value in annual leakage. Use exact source excerpts with no secrets or personal contact details. Avoid alarmist statements, false breach claims and sales promises.`;

export function buildCommercialIntelligence(input: unknown, rawFindings: unknown, targetUrl: string): CommercialIntelligence {
  const raw = obj(rawFindings);
  const candidate = obj(input);
  const target = cleanTarget(targetUrl);
  const copy = publicCopy(raw).slice(0, 140000);
  const corpus: Record<Source, string> = {
    "Public website copy": copy,
    "Website scan": serialize(raw.scan_website),
    "Friction audit": serialize(raw.friction_audit),
    "Brand copy audit": serialize(raw.brand_contradictions),
  };
  const evidence = (v: unknown, onlyWebsite = false): CommercialEvidence | null => {
    const q = obj(v);
    const source = q.source as Source;
    if (!sourceNames.includes(source) || (onlyWebsite && source !== "Public website copy") || !target) return null;
    const excerpt = txt(q.excerpt, 300);
    if (excerpt.length < 8 || !normalize(corpus[source]).toLowerCase().includes(excerpt.toLowerCase())) return null;
    return { source, excerpt, target };
  };
  let clientEvidence = evidence(candidate.client_evidence, true);
  let client = clientEvidence ? txt(candidate.ideal_client, 160) : "";
  if (!client) {
    // Only explicit company audience wording can survive the no-AI fallback.
    const match = copy.match(/\b(?:we serve|we specialize in serving|we work with|our clients include|designed for)\s+([^.!?\n]{8,110})/i);
    if (match) {
      clientEvidence = evidence({source:"Public website copy",excerpt:match[0]}, true);
      if (clientEvidence) client = "Potential target segment: " + txt(match[1], 110);
    }
  }
  if (!client) clientEvidence = null;
  const goal = clientEvidence ? txt(candidate.commercial_goal) : "";
  const criteria = clientEvidence ? txt(candidate.buying_criteria) : "";
  const priceEvidence = evidence(candidate.pricing_evidence, true);
  const priceMatch = priceEvidence?.excerpt.match(/(?:USD\s*\$?|US\$|\$)\s*(\d[\d,]*(?:\.\d{1,2})?)/g);
  const numericPrice = priceMatch?.length === 1 ? Number(priceMatch[0].replace(/[^\d.]/g,"")) : NaN;
  const units = (v: unknown) => typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 1000 ? v : 1;
  const lo = units(candidate.units_low), hi = Math.max(lo, units(candidate.units_high));
  const basis = txt(candidate.pricing_basis, 250);
  const usablePrice = clientEvidence && priceEvidence && Number.isFinite(numericPrice) && numericPrice > 0 && numericPrice <= 1e9 &&
    !!basis && /\b(?:price|pricing|starting|from|per|package|plan|hour|month|year|each|cost|fee|project|service|order|contract)\b/i.test(priceEvidence.excerpt);
  const value: CommercialIntelligence["client_value"] = usablePrice ? {
    status: hi > 1 ? "Illustrative client-value scenario" : "Published price; client value unverified",
    basis: `${basis}. Published price × ${lo}–${hi} assumed purchase units; not actual average client revenue or confirmed loss. Currency as posted; confirm scope and contract terms.`,
    amount_low: Math.round(numericPrice * lo * 100)/100, amount_high: Math.round(numericPrice * hi * 100)/100, evidence: priceEvidence,
  } : {status:"Not established",basis:unknownValue,amount_low:null,amount_high:null,evidence:null};
  const barriers: CommercialIntelligence["barriers"] = [];
  const seen = new Set<string>();
  for (const entry of list(candidate.barriers).slice(0, 8)) {
    const b = obj(entry); const e = evidence(b.evidence);
    const finding = txt(b.finding, 220), impact = txt(b.impact, 300), next = txt(b.next_step, 250);
    if (!e || !finding || !impact || !next || seen.has(e.excerpt.toLowerCase()) || barriers.length >= 3) continue;
    seen.add(e.excerpt.toLowerCase());
    barriers.push({finding,impact,next_step:next,evidence:e});
  }
  // On synthesis timeout, use an existing friction signal only if its quote
  // literally appears on the public website; no invented obstacle.
  if (!barriers.length && clientEvidence) {
    for (const row of list(obj(raw.friction_audit).flaggedPhrases).slice(0, 20)) {
      const f = obj(row), e = evidence({source:"Public website copy", excerpt:f.originalPhrase},true);
      const issue = txt(f.issue,220);
      if (e && issue) {
        barriers.push({finding:issue,impact:"This wording may affect clarity for the target buyer. Confirm against customer feedback and conversion records.",next_step:"Review this wording with buyers and compare qualified inquiry conversion.",evidence:e}); break;
      }
    }
  }
  return {
    status: clientEvidence || barriers.length ? "Evidence-linked hypothesis" : "Insufficient evidence",
    ideal_client: client || unknownClient, client_evidence: clientEvidence,
    commercial_goal: goal || "Confirm the company's priority customer and growth objective.",
    buying_criteria: criteria || "Confirm the buyer's decision criteria with first-party sales evidence.",
    client_value: value, barriers,
    outreach_role: barriers.length ? txt(candidate.outreach_role,100) || "Sales or business development leadership" : "Business owner or commercial leadership",
    outreach_question: clientEvidence && barriers.length ? txt(candidate.outreach_question,220) || "Is this affecting the quality of inquiries from your target customers?" : defaultQuestion,
  };
}

export function readCommercialIntelligence(value: unknown): CommercialIntelligence | null {
  const v = obj(value);
  if (!["Evidence-linked hypothesis","Insufficient evidence"].includes(String(v.status)) || typeof v.ideal_client !== "string" ||
    typeof v.commercial_goal !== "string" || typeof v.buying_criteria !== "string" || typeof v.outreach_role !== "string" || typeof v.outreach_question !== "string" ||
    typeof obj(v.client_value).basis !== "string" || typeof obj(v.client_value).status !== "string" || !Array.isArray(v.barriers)) return null;
  const validEvidence = (e:unknown) => {
    const x = obj(e);
    return typeof x.source==="string" && typeof x.excerpt==="string" && typeof x.target==="string";
  };
  const val = obj(v.client_value);
  if ((v.client_evidence !== null && !validEvidence(v.client_evidence)) || (val.evidence !== null && !validEvidence(val.evidence)) ||
      ![val.amount_low,val.amount_high].every(n=>n===null || (typeof n==="number" && Number.isFinite(n))) ||
      !v.barriers.every(b=>{const x=obj(b);return typeof x.finding==="string" && typeof x.impact==="string" && typeof x.next_step==="string" && validEvidence(x.evidence)})) return null;
  return v as unknown as CommercialIntelligence;
}
export function commercialRows(c: CommercialIntelligence): {label:string;value:string}[] {
  const ev = (e:CommercialEvidence) => [e.source, e.excerpt, e.target].join(" | ");
  const value = c.client_value;
  const price = value.amount_low !== null && value.amount_high !== null
    ? value.amount_low === value.amount_high ? "$"+value.amount_low.toLocaleString("en-US") : "$"+value.amount_low.toLocaleString("en-US")+"–$"+value.amount_high.toLocaleString("en-US") : "";
  return [
    {label:"Evidence status",value:c.status},
    {label:"Ideal client (hypothesis)",value:c.ideal_client},
    ...(c.client_evidence ? [{label:"Client evidence",value:ev(c.client_evidence)}] : []),
    {label:"Commercial objective",value:c.commercial_goal},
    {label:"Buyer decision criteria",value:c.buying_criteria},
    {label:"Value of one client",value:[value.status,price,value.basis].filter(Boolean).join(" | ")},
    ...(value.evidence ? [{label:"Price evidence",value:ev(value.evidence)}] : []),
    ...(c.barriers.length ? c.barriers.flatMap((b,i)=>[
      {label:`Priority ${i+1}: acquisition barrier`,value:b.finding},
      {label:"Supporting evidence",value:ev(b.evidence)},
      {label:"Potential commercial effect",value:b.impact},
      {label:"Next verification / action",value:b.next_step},
    ]) : [{label:"Acquisition barriers",value:"No evidence-linked barrier was established in this pass. Validate the buyer journey with the company."}]),
    {label:"Recommended decision-maker role",value:c.outreach_role},
    {label:"First validation question",value:c.outreach_question},
  ];
}

/** Draft only, never sent. No estimates are treated as actual losses. */
export function buildCommercialOutreach(c:CommercialIntelligence, company:string) {
  const b = c.barriers[0];
  const name = txt(company,120) || "your company";
  const opportunity = c.client_evidence ? `Your public positioning suggests that ${c.ideal_client} may be an important customer segment.\n\n` : "";
  return {
    subject: b ? `Question about client acquisition at ${name}` : `Question about ${name}'s ideal clients`,
    body: b ? `Hi,\n\n${opportunity}The ${b.evidence.source.toLowerCase()} for ${b.evidence.target} surfaced this observation: "${b.evidence.excerpt}".\n\n${b.impact} This is a potential issue, not a verified lost sale.\n\n${c.outreach_question}\n\nA practical next step: ${b.next_step}\n\nI thought your team should have the evidence to review.` :
      `Hi,\n\n${opportunity}${c.outreach_question}\n\nThe public scan did not establish a supported acquisition barrier or actual client value. I would rather confirm those with your team than assume.`,
  };
}
