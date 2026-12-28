import {describe,it,expect} from "vitest";
import {buildCommercialIntelligence,buildCommercialOutreach,commercialRows,readCommercialIntelligence} from "../../supabase/functions/_shared/golden-commercial-intelligence.ts";
import {buildGoldenReportModel,modelText,auditGoldenReportParity} from "./goldenReportModel";
import {QA_FULL_REPORT,QA_META} from "./goldenReportParity.fixture";
const target="https://example.com/?token=hidden";
const raw={firecrawl_scrape:{data:{markdown:"We serve commercial property managers. Maintenance plan from $2,500 per project. Residential roofing for homeowners."}},scan_website:{forms:"No clear quote request"},crm:{customer:"Private CRM record"}};
const candidate={ideal_client:"Commercial property managers",client_evidence:{source:"Public website copy",excerpt:"We serve commercial property managers."},commercial_goal:"Obtain recurring commercial maintenance projects",buying_criteria:"Evidence of commercial capacity",pricing_evidence:{source:"Public website copy",excerpt:"Maintenance plan from $2,500 per project."},pricing_basis:"Commercial maintenance project",units_low:1,units_high:4,barriers:[{finding:"Residential-focused copy",impact:"Commercial buyers may not see relevant proof.",next_step:"Check qualified inquiries and publish relevant commercial case studies.",evidence:{source:"Public website copy",excerpt:"Residential roofing for homeowners."}}],outreach_role:"Commercial sales director",outreach_question:"Do commercial inquiries convert at the rate you expect?"};
describe("commercial vulnerability intelligence",()=>{
 it("links buyer, scenario arithmetic, barrier and outreach to saved public evidence",()=>{
   const c=buildCommercialIntelligence(candidate,raw,target);
   expect(c.ideal_client).toBe("Commercial property managers");expect(c.client_value.amount_low).toBe(2500);expect(c.client_value.amount_high).toBe(10000);
   expect(c.client_value.status).toBe("Illustrative client-value scenario");expect(c.barriers).toHaveLength(1);
   expect(c.client_evidence?.target).toBe("https://example.com/");expect(buildCommercialOutreach(c,"Example").body).toContain("not a verified lost sale");
   expect(commercialRows(c).map(r=>r.value).join(" ")).toContain("Commercial sales director");
 });
 it("does not accept invented quotations or private CRM evidence, nor fabricate client values",()=>{
   const c=buildCommercialIntelligence({...candidate,client_evidence:{source:"Public website copy",excerpt:"Invented ideal client"},pricing_evidence:{source:"Public website copy",excerpt:"$90,000 per contract"},barriers:[{...candidate.barriers[0],evidence:{source:"CRM",excerpt:"Private CRM record"}}]}, {}, target);
   expect(c.status).toBe("Insufficient evidence");expect(c.client_value.amount_low).toBeNull();expect(c.barriers).toEqual([]);expect(buildCommercialOutreach(c,"Example").body).not.toContain("Private CRM");
 });
 it("produces a cautious fallback without a successful synthesis",()=>{
   const c=buildCommercialIntelligence(null,raw,target);
   expect(c.ideal_client).toContain("commercial property managers");expect(c.client_value.status).toBe("Not established");
   expect(readCommercialIntelligence({status:"Evidence-linked hypothesis"})).toBeNull();
 });
 it("renders all substantive saved fields in the archival and executive model without changing totals",()=>{
   const commercial=buildCommercialIntelligence(candidate,raw,target);
   const report={...QA_FULL_REPORT,commercial_intelligence:commercial};
   const base=buildGoldenReportModel({report:QA_FULL_REPORT,...QA_META});
   const complete=buildGoldenReportModel({report,...QA_META});
   const executive=buildGoldenReportModel({report,...QA_META,profile:"executive"});
   expect(modelText(complete)).toContain("Commercial Vulnerability Intelligence");
   expect(modelText(executive)).toContain("Commercial property managers");expect(complete.leakage).toEqual(base.leakage);
   expect(auditGoldenReportParity(report,complete).ok).toBe(true);
 });
});
