import {describe,it,expect} from "vitest";
import {scanChatGPTBusinessProfile,reviewProfileCheck,officialBusinessLink} from "../../supabase/functions/_shared/golden-chatgpt-profile.ts";
import {buildGoldenReportModel,modelText,auditGoldenReportParity} from "@/lib/goldenReportModel";
import {QA_FULL_REPORT,QA_META} from "./goldenReportParity.fixture";
describe("ChatGPT business profile evidence",()=>{
 it("finds public business links in existing crawl but never infers ownership",()=>{
  const check=scanChatGPTBusinessProfile({data:{markdown:"Company website",links:["https://chatgpt.com/b/acme?token=private","https://chatgpt.com/g/g-general","https://chatgpt.com.evil.org/b/fake","https://chatgpt.com/business-hub/"]}},null,"https://acme.example");
  expect(check.candidate_links).toEqual(["https://chatgpt.com/b/acme"]);expect(check.visibility).toBe("profile_link_found");expect(check.status).toBe("not_verified");
 });
 it("does not label missing listings or failed crawls unclaimed",()=>{
  expect(scanChatGPTBusinessProfile({data:{markdown:"a".repeat(100)}},null,"acme.example").visibility).toBe("no_link_detected");
  expect(scanChatGPTBusinessProfile({error:"timeout"},null,"acme.example").visibility).toBe("crawl_unavailable");
  expect(scanChatGPTBusinessProfile(null,null,"acme.example").status).toBe("not_verified");
 });
 it("requires matched website, official link and explicit observation for manual status",()=>{
  const base=scanChatGPTBusinessProfile(null,null,"https://www.acme.example");
  const evidence={status:"unclaimed",matched_domain:"acme.example",source_url:"https://chatgpt.com/business-hub/?sensitive=1",location:"Online service",observation:"Official status explicitly displayed as unclaimed."};
  const reviewed=reviewProfileCheck(base,evidence);expect(reviewed.status).toBe("unclaimed");expect(reviewed.review?.source_url).toBe("https://chatgpt.com/business-hub/");expect(reviewed.next_step).toContain("complimentary");
  expect(()=>reviewProfileCheck(base,{...evidence,matched_domain:"different.example"})).toThrow();expect(()=>reviewProfileCheck(base,{...evidence,source_url:"https://chatgpt.com.evil.org/business-hub/"})).toThrow();expect(()=>reviewProfileCheck(base,{...evidence,observation:""})).toThrow();expect(officialBusinessLink("https://chatgpt.com/b/foo/other")).toBeNull();
 });
 it("renders saved visibility evidence in both PDFs without changing financial totals",()=>{
  const check=scanChatGPTBusinessProfile({data:{links:["https://chatgpt.com/b/acme"]}},null,"https://acme.example");
  const report={...QA_FULL_REPORT,chatgpt_business_profile:check};
  const base=buildGoldenReportModel({report:QA_FULL_REPORT,...QA_META});
  const complete=buildGoldenReportModel({report,...QA_META});
  const executive=buildGoldenReportModel({report,...QA_META,profile:"executive"});
  expect(modelText(complete)).toContain("https://chatgpt.com/b/acme");
  expect(modelText(executive)).toContain("not_verified");
  expect(complete.leakage).toEqual(base.leakage);
  expect(auditGoldenReportParity(report,complete).ok).toBe(true);
 });
});