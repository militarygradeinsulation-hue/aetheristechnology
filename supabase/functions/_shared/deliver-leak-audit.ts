import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';
import { buildSignalGoldenAppendix } from './leak-audit-appendix.ts';
import { verifiedSignalSubmission } from './signal-golden-policy.ts';
import { sendSignalGoldenLead } from './signal-golden-command.ts';
import { sendTemplateEmail } from './transactional-email-templates/send-email.ts';

// Gate delivery again at the last point before email, including scanner
// completion callbacks. A legacy questionnaire is not mailbox proof.
export async function deliverLeakAuditSubmission(submissionId: string) {
  const sb = createClient(Deno.env.get('SUPABASE_URL') || '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '');
  const { data: submission, error } = await sb.from('aetheris_company_audit_submissions')
    .select('case_id, contact_email, submission_answers').eq('id', submissionId).single();
  if (error || !submission) throw new Error('Assessment request not found');
  const { data: companyCase } = await sb.from('aetheris_company_audit_cases')
    .select('domain, private_scan_id').eq('id', submission.case_id).single();
  if (!companyCase) return { status: 'review' };
  if (!verifiedSignalSubmission(submission.submission_answers,submission.contact_email,companyCase.domain)) {
    return { status: 'email_verification_required' };
  }
  const marker=submission.submission_answers as Record<string,unknown>;
  if (marker.delivery_status==="sent") return {status:"sent"};
  const notify=async (status:"delivered"|"review")=>{
    const commandSynced=await sendSignalGoldenLead({
      id:submissionId,email:submission.contact_email,domain:companyCase.domain,status,
      followUpConsent:marker.follow_up_consent===true,
    });
    await sb.from("assessment_leads").update({answers:{
      source:"signal_golden",domain:companyCase.domain,case_id:submission.case_id,
      score_available:false,verified:true,follow_up_consent:marker.follow_up_consent===true,
      status,command_synced:commandSynced,
    }}).eq("id",submissionId);
    return commandSynced;
  };
  if (!companyCase.private_scan_id) return { status: 'pending' };
  const { data: scan } = await sb.from('forensic_scans').select('status, report, target_url')
    .eq('id', companyCase.private_scan_id).single();
  if (scan?.status === 'failed') {await notify("review");return {status:"review"};}
  if (!scan || scan.status !== 'completed') return { status: 'pending' };
  let host = '';
  try { host = new URL(scan.target_url).hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, ''); } catch { return { status: 'review' }; }
  // Duplicate retry/worker completion calls retain the same per-recipient key.
  if (host !== companyCase.domain) {await notify("review");return { status: 'review' };}
  const appendix = buildSignalGoldenAppendix(scan.report, companyCase.domain);
  if (!appendix) {await notify("review");return { status: 'review' };}
  const result = await sendTemplateEmail('leak-audit-findings', submission.contact_email, {
    templateData: { appendix },
    idempotencyKey: `leak-audit-findings:${submissionId}:${companyCase.private_scan_id}`,
  });
  if (result.sent) {
    await sb.from("aetheris_company_audit_submissions").update({
      submission_answers:{...marker,delivery_status:"sent",delivered_at:new Date().toISOString()},
    }).eq("id",submissionId);
  }
  await notify(result.sent?"delivered":"review");
  return { status: result.sent ? 'sent' : 'suppressed' };
}
