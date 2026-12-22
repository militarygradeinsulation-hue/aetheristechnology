// Non-financial, evidence-only profile visibility check. No new crawler or AI calls.
export const BUSINESS_HUB_URL = "https://chatgpt.com/business-hub/";
export type ProfileClaimStatus = "not_verified" | "claimed" | "unclaimed" | "not_found";
export type BusinessProfileCheck = {
  status: ProfileClaimStatus;
  visibility: "profile_link_found" | "no_link_detected" | "crawl_unavailable";
  checked_at: string;
  target_domain: string;
  candidate_links: string[];
  observation: string;
  next_step: string;
  business_hub: string;
  review?: { checked_at: string; source_url: string; matched_domain: string; location: string; observation: string; method: "authorized_staff_review" };
};
export function profileDomain(input: string): string {
  try { const url = new URL(/^https?:\/\//i.test(input) ? input : "https://" + input); return url.hostname.toLowerCase().replace(/^www\./, ""); } catch { return ""; }
}
export function officialBusinessLink(value: string): string | null {
  try {
    const u = new URL(value);
    // Published Business Agent share links are distinct from generic GPTs,
    // regular ChatGPT conversations and Business Hub onboarding links.
    if (u.protocol !== "https:" || u.hostname !== "chatgpt.com" || u.username || u.password || u.port || !/^\/b\/[a-z0-9][a-z0-9_-]{0,199}\/?$/i.test(u.pathname)) return null;
    return u.origin + u.pathname.replace(/\/$/, "");
  } catch { return null; }
}
function record(v: unknown): Record<string, unknown> { return v && typeof v === "object" && !Array.isArray(v) ? v as Record<string,unknown> : {}; }
export function scanChatGPTBusinessProfile(scrape: unknown, map: unknown, target: string, at = new Date().toISOString()): BusinessProfileCheck {
  const root = record(scrape), data = record(root.data), mapped = record(map);
  const evidence = Object.keys(data).length ? data : root;
  const texts = [evidence.markdown, evidence.summary].filter((s): s is string => typeof s === "string");
  const candidates = new Set<string>();
  const add = (value: unknown) => { if (typeof value !== "string") return; const safe = officialBusinessLink(value); if (safe && candidates.size < 12) candidates.add(safe); };
  // Read actual links emitted by existing crawl, and literal URLs in its text.
  for (const list of [evidence.links, mapped.links, record(mapped.data).links, Array.isArray(mapped.data) ? mapped.data : null]) {
    if (!Array.isArray(list)) continue;
    for (const item of list.slice(0, 1000)) add(typeof item === "string" ? item : record(item).url);
  }
  for (const text of texts) for (const m of text.slice(0, 500_000).matchAll(/https:\/\/chatgpt\.com\/b\/[a-z0-9_-]+(?:\/[\w-]*)?/gi)) add(m[0]);
  const usable = texts.some(t=>t.trim().length > 80) || (Array.isArray(evidence.links) && evidence.links.length > 0);
  const visibility = candidates.size ? "profile_link_found" : usable ? "no_link_detected" : "crawl_unavailable";
  return {
    status: "not_verified", visibility, checked_at: at, target_domain: profileDomain(target),
    candidate_links: [...candidates],
    observation: candidates.size ? "The crawl found a public ChatGPT Business Agent link. This is a candidate, not proof that the target owns a claimed listing." :
      usable ? "No ChatGPT Business Agent link was detected in the captured website material. This does not show whether a listing exists or is claimed." :
        "The crawl did not return enough website evidence to assess linked ChatGPT business visibility.",
    next_step: "Check the exact business name, website and location in official Business Hub. If confirmed unclaimed, offer complimentary owner-led claim guidance. If claimed, review listing accuracy. Do not claim on the prospect's behalf.",
    business_hub: BUSINESS_HUB_URL,
  };
}
export function reviewProfileCheck(base: BusinessProfileCheck, input: unknown, at = new Date().toISOString()): BusinessProfileCheck {
  const p = record(input), status = p.status;
  if (status !== "claimed" && status !== "unclaimed" && status !== "not_found" && status !== "not_verified") throw Error("Invalid claim status");
  const matched = typeof p.matched_domain === "string" ? profileDomain(p.matched_domain.trim()) : "";
  if (!base.target_domain || matched !== base.target_domain) throw Error("Match the report website exactly.");
  const source = typeof p.source_url === "string" ? p.source_url.trim() : "";
  let sourceUrl: string;
  try { const u = new URL(source); if (u.protocol !== "https:" || u.hostname !== "chatgpt.com" || u.username || u.password || u.port || (!officialBusinessLink(source) && !/^\/business-hub\/?$/.test(u.pathname))) throw Error("Invalid"); sourceUrl = u.origin + u.pathname; } catch { throw Error("Use an official Business Hub or Business Agent URL."); }
  const location = typeof p.location === "string" ? p.location.trim() : "";
  const observation = typeof p.observation === "string" ? p.observation.trim() : "";
  if (!location || location.length > 180 || !observation || observation.length > 700) throw Error("Record matching location or online service and the explicit public evidence observed.");
  return {...base, status, next_step: status==="unclaimed" ? "Offer complimentary owner-led claim guidance. The owner retains control; do not initiate verification on the prospect's behalf." : status==="claimed" ? "Review the claimed profile for accuracy and offer help maintaining public business details." : "Offer a visibility review, not an assertion that the business is unclaimed.",
    review:{checked_at:at, source_url:sourceUrl, matched_domain:matched, location, observation, method:"authorized_staff_review"}};
}
export function profileClaimLabel(status: unknown): string {
  return status==="claimed" ? "Claimed (staff review)" : status==="unclaimed" ? "Unclaimed (staff review)" : status==="not_found" ? "Listing not found in staff review" : "Claim status not verified";
}
