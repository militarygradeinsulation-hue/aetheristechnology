import { useState } from "react";
import { buildCommercialOutreach, commercialRows, readCommercialIntelligence } from "../../supabase/functions/_shared/golden-commercial-intelligence.ts";
export function GoldenCommercialIntelligence({value,company,staff}:{value:unknown;company:string;staff:boolean}) {
  const data=readCommercialIntelligence(value);
  const [copied,setCopied]=useState(false);
  if(!data) return <section className="rounded-lg border border-border p-4"><h3 className="font-semibold">Commercial Vulnerability Intelligence</h3><p className="text-sm text-muted-foreground">This older report has no saved commercial intelligence. A new authorized scan generates this chapter.</p></section>;
  const draft=staff ? buildCommercialOutreach(data,company) : null;
  return <section className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-4 space-y-4">
    <div><div className="text-[10px] uppercase tracking-widest font-mono text-amber-500">Client acquisition intelligence</div><h3 className="font-serif text-xl font-bold">Commercial Vulnerability Intelligence</h3><p className="text-sm text-muted-foreground">Evidence-backed hypotheses. Client value is not verified revenue or an additional leak.</p></div>
    <dl className="grid gap-3 sm:grid-cols-2">{commercialRows(data).map((row,i)=><div key={i} className="min-w-0 rounded-md border border-border bg-background/50 p-3"><dt className="text-xs font-medium text-amber-500">{row.label}</dt><dd className="text-sm break-words whitespace-pre-wrap mt-1">{row.value}</dd></div>)}</dl>
    {draft && <div className="rounded-lg border border-border bg-background p-3 space-y-2"><h4 className="font-semibold">Staff outreach draft</h4><p className="text-xs text-muted-foreground">Review the evidence and recipient before sending. Nothing is sent automatically.</p><p className="text-sm font-medium">{draft.subject}</p><div className="text-sm whitespace-pre-wrap break-words">{draft.body}</div><button type="button" className="text-sm font-medium border border-border px-3 py-2 rounded-md" onClick={async()=>{try{await navigator.clipboard.writeText(draft.subject+"\n\n"+draft.body);setCopied(true)}catch{setCopied(false)}}}>{copied?"Copied":"Copy outreach"}</button></div>}
  </section>
}
