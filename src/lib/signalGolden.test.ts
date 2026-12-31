import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { hasRecentMailboxAuth, signalGoldenTarget, signalGoldenMailbox, signalSubmissionId, verifiedSignalSubmission } from "../../supabase/functions/_shared/signal-golden-policy";
import { buildSignalGoldenAppendix } from "../../supabase/functions/_shared/leak-audit-appendix";

const person={id:"test-user",email:"owner@example.com",email_confirmed_at:"2026-12-31T00:00:00Z",is_anonymous:false};
const marker={source:"signal_golden",verified:true,authorized:true,user_id:person.id,verified_at:"2026-12-31T00:00:00Z"};
const token=(email:string,method:string,stamp:number,phone="")=>"x."+Buffer.from(JSON.stringify({email,phone,role:"authenticated",amr:[{method,timestamp:stamp}]})).toString("base64url")+".x";
describe("Signal Golden verified intake",()=>{
  it("requires verified mailbox, exact domain and affirmative authority",()=>{
    const t=signalGoldenTarget("https://www.example.com/about",person,true);
    expect(t).toMatchObject({domain:"example.com",url:"https://example.com/",email:"owner@example.com"});
    expect(()=>signalGoldenTarget("example.com",{...person,email_confirmed_at:undefined},true)).toThrow();
    expect(()=>signalGoldenTarget("example.com",person,false)).toThrow();
    expect(()=>signalGoldenTarget("other.com",person,true)).toThrow();
    expect(()=>signalGoldenTarget("example.com",{...person,is_anonymous:true},true)).toThrow();
    expect(signalGoldenMailbox("gmail.com","someone@gmail.com")).toBe(false);
    expect(signalGoldenMailbox("http://127.0.0.1","a@127.0.0.1")).toBe(false);
    expect(signalGoldenMailbox("example.com","a@notexample.com")).toBe(false);
  });
  it("rejects password-only, wrong mailbox, stale OTP, and phone sessions",()=>{
    const now=1_000_000;
    expect(hasRecentMailboxAuth(token(person.email,"otp",now),person.email,now)).toBe(true);
    expect(hasRecentMailboxAuth(token(person.email,"magiclink",now),person.email,now)).toBe(true);
    expect(hasRecentMailboxAuth(token(person.email,"password",now),person.email,now)).toBe(false);
    expect(hasRecentMailboxAuth(token(person.email,"otp",now-3601),person.email,now)).toBe(false);
    expect(hasRecentMailboxAuth(token("other@example.com","otp",now),person.email,now)).toBe(false);
    expect(hasRecentMailboxAuth(token(person.email,"otp",now,"1234567890"),person.email,now)).toBe(false);
  });
  it("rejects legacy/forged user data at delivery and derives a stable opaque dedupe id",async ()=>{
    expect(verifiedSignalSubmission(marker,person.email,"example.com")).toBe(true);
    expect(verifiedSignalSubmission({...marker,verified:false},person.email,"example.com")).toBe(false);
    expect(verifiedSignalSubmission({q1:4},person.email,"example.com")).toBe(false);
    expect(verifiedSignalSubmission(marker,person.email,"other.com")).toBe(false);
    const a=await signalSubmissionId("test-server-key","example.com",person.email);
    expect(a).toMatch(/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-8[a-f0-9]{3}-[a-f0-9]{12}$/);
    expect(a).toBe(await signalSubmissionId("test-server-key","example.com",person.email));
    expect(a).not.toBe(await signalSubmissionId("test-server-key","example.com","other@example.com"));
  });
  it("never releases internal/private, off-domain, security or financial totals from a cached report",()=>{
    const publicClaim={claim_id:"public",category:"seo",statement:"Page titles repeat.",status:"verified",source_kind:"raw_html",source_url:"https://example.com/services"};
    const report={compiler:{state:"compiled",violations:[]},overall_leakage:{annual_low:1,annual_high:2},
      evidence_ledger:[publicClaim,{...publicClaim,claim_id:"secret",source_kind:"database",statement:"Customer database export"},
        {...publicClaim,claim_id:"other",source_url:"https://other.example.com/p"}],
      compiled_findings:[
        {statement:"Improve discoverability.",status:"verified",category:"seo",chapter_slug:"seo",claim_ids:["public"]},
        {statement:"Customer database exposed.",status:"verified",category:"seo",chapter_slug:"seo",claim_ids:["secret"]},
        {statement:"A mixed-source finding",status:"verified",category:"seo",chapter_slug:"seo",claim_ids:["public","secret"]},
        {statement:"External site finding",status:"verified",category:"seo",chapter_slug:"seo",claim_ids:["other"]},
        {statement:"Vulnerability in the admin panel",status:"verified",category:"seo",chapter_slug:"seo",claim_ids:["public"]},
      ],chapters:[{slug:"seo",what_to_do:{this_week:["Write distinct titles.","Expose private admin endpoint."]}}]};
    const appendix=buildSignalGoldenAppendix(report,"example.com");
    expect(appendix?.annual).toBeNull();
    expect(appendix?.findings).toHaveLength(1);
    expect(appendix?.findings[0].solutions).toEqual(["Write distinct titles."]);
    expect(JSON.stringify(appendix)).not.toContain("database");
  });
  it("retains service-only dispatch, atomic budget and private passive mode",()=>{
    const handler=readFileSync("supabase/functions/company-leak-audit/index.ts","utf8");
    const scanner=readFileSync("supabase/functions/forensic-scan-all/index.ts","utf8");
    const delivery=readFileSync("supabase/functions/_shared/deliver-leak-audit.ts","utf8");
    const sql=readFileSync("supabase/migrations/20261014233500_private_golden_daily_cap_hardening.sql","utf8");
    expect(handler.indexOf("sb.auth.getUser")).toBeLessThan(handler.indexOf("await queuePrivateGolden(companyCase.id"));
    expect(handler).toContain('capability=signal-golden-private');
    expect(handler).toContain('claim_private_company_golden');
    expect(sql).toContain("pg_advisory_xact_lock");
    expect(sql).toContain(">= 3");
    expect(scanner).toContain("private_intake: serviceRoleCaller && body.private_intake === true");
    expect(scanner).toContain("if (publicIntake)");
    expect(scanner).toContain("if (parsedBrand && !savedScan.private_intake)");
    expect(delivery).toContain("verifiedSignalSubmission");
  });
});
