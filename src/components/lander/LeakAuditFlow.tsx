import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ArrowRight, ShieldCheck, ChevronLeft, ChevronRight, Mail } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { normalizePublicCompanyUrl } from '../../../supabase/functions/_shared/company-audit-offers';
import architectLogo from '@/assets/architect-logo.jpg';
import leakAuditIntro from '@/assets/leak-audit-intro.mp4';
import { ClickToPlayVideo } from '@/components/ClickToPlayVideo';

// 14 questions across 4 categories. Each scored 0–4 (Never → Always systemized).
interface Q {
  id: string;
  cat: 'capture' | 'response' | 'drag' | 'trust';
  text: string;
}

const QUESTIONS: Q[] = [
  // Lead Capture (4)
  { id: 'q1', cat: 'capture', text: 'Every inbound channel (form, phone, email, DM, walk-in) lands in a single tracked system.' },
  { id: 'q2', cat: 'capture', text: 'You can name your top 3 lead sources by revenue this quarter — not just by volume.' },
  { id: 'q3', cat: 'capture', text: 'Every lead is tagged with source on capture, automatically.' },
  { id: 'q4', cat: 'capture', text: 'Zero leads are routed to a single human inbox (Gmail/Outlook) with no backup.' },
  // Response & Follow-Up (4)
  { id: 'q5', cat: 'response', text: 'New inbound leads receive a real human or auto-response in under 5 minutes during business hours.' },
  { id: 'q6', cat: 'response', text: 'Every quoted/proposed deal has a scheduled second touch within 72 hours — without anyone remembering to do it.' },
  { id: 'q7', cat: 'response', text: 'You have a defined cadence for follow-ups beyond the second touch (Day 7, 14, 30…).' },
  { id: 'q8', cat: 'response', text: 'You can pull a list right now of every "stalled" deal older than 14 days with no activity.' },
  // Operational Drag (3)
  { id: 'q9', cat: 'drag', text: 'No single person is the bottleneck for invoicing, scheduling, or client onboarding.' },
  { id: 'q10', cat: 'drag', text: 'Repeated tasks (reports, status updates, intake forms) are automated, not retyped weekly.' },
  { id: 'q11', cat: 'drag', text: 'Your team can find any client document or past quote in under 60 seconds.' },
  // Trust & Conversion (3)
  { id: 'q12', cat: 'trust', text: 'Your website tells a visitor exactly what you do, who it\'s for, and what to do next within 5 seconds.' },
  { id: 'q13', cat: 'trust', text: 'Pricing, process, or "what happens next" is visible — not hidden behind a contact form.' },
  { id: 'q14', cat: 'trust', text: 'Visible proof (case studies, names, numbers, real results) backs every major claim on the site.' },
];

const CATS = {
  capture: { label: 'Lead Capture', max: 16 },
  response: { label: 'Response & Follow-Up', max: 16 },
  drag: { label: 'Operational Drag', max: 12 },
  trust: { label: 'Trust & Conversion', max: 12 },
} as const;

const REVENUE_BANDS: { value: string; label: string; midpoint: number }[] = [
  { value: 'sub_500k', label: 'Under $500K', midpoint: 250_000 },
  { value: '500k_1m', label: '$500K – $1M', midpoint: 750_000 },
  { value: '1m_3m', label: '$1M – $3M', midpoint: 2_000_000 },
  { value: '3m_10m', label: '$3M – $10M', midpoint: 6_000_000 },
  { value: '10m_plus', label: '$10M+', midpoint: 15_000_000 },
];

const SCALE = [
  { v: 0, label: 'Never' },
  { v: 1, label: 'Rarely' },
  { v: 2, label: 'Sometimes' },
  { v: 3, label: 'Mostly' },
  { v: 4, label: 'Always' },
];

type Step = 'intake' | 'questions' | 'gate' | 'result';
type PersonalizedAudit = { domain: string; repeated: boolean; deliveryStatus: string };

export const LeakAuditFlow: React.FC<{ embedded?: boolean }> = ({ embedded = false }) => {
  const [step, setStep] = useState<Step>('intake');
  const [revenueBand, setRevenueBand] = useState<string>('');
  const [website, setWebsite] = useState('');
  const [personalized, setPersonalized] = useState<PersonalizedAudit | null>(null);
  const [name, setName] = useState('');
  const [company, setCompany] = useState('');
  const [email, setEmail] = useState('');
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [qIndex, setQIndex] = useState(0);
  const [submitting, setSubmitting] = useState(false);

  const currentQ = QUESTIONS[qIndex];
  const totalQs = QUESTIONS.length;
  const answeredCount = Object.keys(answers).length;
  const allAnswered = answeredCount === totalQs;

  const handleAnswer = (v: number) => {
    setAnswers((a) => ({ ...a, [currentQ.id]: v }));
    if (qIndex < totalQs - 1) {
      setTimeout(() => setQIndex((i) => i + 1), 120);
    }
  };

  const handleStartQuestions = () => {
    if (!revenueBand) {
      toast.error('Pick a revenue band first.');
      return;
    }
    try { normalizePublicCompanyUrl(website); }
    catch { toast.error('Enter a valid public business website.'); return; }
    setStep('questions');
  };

  const handleSubmitGate = async () => {
    if (!email || !email.includes('@')) {
      toast.error("Enter a valid email address.");
      return;
    }
    if (!allAnswered) return;
    setSubmitting(true);
    try {
      const { data, error } = await supabase.functions.invoke('company-leak-audit', {
        body: { website, company, name, email, revenueBand, answers },
      });
      if (error || data?.saved !== true) {
        throw new Error(data?.error || error?.message || 'Unable to save your request.');
      }
      setPersonalized({ domain: data.domain, repeated: data.repeated === true, deliveryStatus: data.deliveryStatus });
      setStep('result');
      toast.success('Your Leak Audit request is saved.');
    } catch {
      toast.error('Your request could not be confirmed. Please try again; no email delivery has been promised.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto">
      {/* INTAKE */}
      {step === 'intake' && (
        <div className="space-y-8">
          <div className="text-center">
            {!embedded && (
              <div className="flex justify-center mb-6">
                <ClickToPlayVideo
                  videoSrc={leakAuditIntro}
                  posterSrc={architectLogo}
                  alt="The Architect — watch the Leak Audit intro"
                  className="w-full max-w-2xl aspect-video rounded-xl overflow-hidden border border-amber/30 shadow-[0_0_40px_-12px_hsl(var(--amber)/0.5)]"
                />
              </div>
            )}
            <div className="inline-flex items-center gap-2 font-case text-[10px] uppercase tracking-widest text-amber mb-3 px-3 py-1 border border-amber/30 rounded-sm">
              Free Self-Audit · ~6 minutes
            </div>
            {embedded ? (
              <h2 className="font-forensic text-3xl md:text-4xl font-bold text-foreground leading-[1.05] mb-5">
                The Leak Audit<sup className="text-xl text-amber">™</sup>
              </h2>
            ) : (
              <h1 className="font-forensic text-4xl md:text-6xl font-bold text-foreground leading-[1.05] mb-5">
                The Leak Audit<sup className="text-2xl text-amber">™</sup>
              </h1>
            )}
            <p className="text-xl text-muted-foreground leading-relaxed max-w-2xl mx-auto">
              Enter your company website and answer 14 operational questions. Save your self-assessment, then verify your company mailbox to request a private Golden Report business findings appendix.
            </p>
          </div>

          <div id="leak-audit-start" className="glass rounded-lg border border-border/60 p-6 md:p-8 space-y-5 scroll-mt-28">
            <div>
              <Label htmlFor="audit-website" className="font-case text-[10px] uppercase tracking-widest text-muted-foreground">
                Company website <span className="text-amber">*</span>
              </Label>
              <Input
                id="audit-website"
                type="url"
                inputMode="url"
                autoComplete="url"
                placeholder="https://yourcompany.com"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
                className="mt-2"
                required
              />
              <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                One Golden Report per company website. If we already have your report, we reuse it.
                You receive the findings appendix; the complete case file stays private.
              </p>
            </div>
            <div>
              <Label className="font-case text-[10px] uppercase tracking-widest text-muted-foreground">
                Annual Revenue Band
              </Label>
              <div className="grid sm:grid-cols-3 gap-2 mt-2">
                {REVENUE_BANDS.map((b) => (
                  <button
                    key={b.value}
                    onClick={() => setRevenueBand(b.value)}
                    className={`px-3 py-3 rounded-md border text-sm font-medium transition-all ${
                      revenueBand === b.value
                        ? 'border-amber bg-amber/10 text-amber'
                        : 'border-border/60 text-muted-foreground hover:border-amber/40 hover:text-foreground'
                    }`}
                  >
                    {b.label}
                  </button>
                ))}
              </div>
              <p className="text-xs text-muted-foreground mt-2 italic">
                Context for our internal analysis. We do not invent a verified dollar loss from these answers.
              </p>
            </div>

            <Button
              onClick={handleStartQuestions}
              size="lg"
              className="w-full bg-amber text-primary-foreground hover:bg-amber/90"
            >
              Begin the Audit
              <ArrowRight className="ml-2 w-4 h-4" />
            </Button>
          </div>
        </div>
      )}

      {/* QUESTIONS */}
      {step === 'questions' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <div className="font-case text-xs uppercase tracking-widest text-muted-foreground">
              Question {qIndex + 1} / {totalQs}
            </div>
            <div className="font-case text-xs uppercase tracking-widest text-amber">
              {CATS[currentQ.cat].label}
            </div>
          </div>

          <div className="h-1 bg-border/40 rounded-full overflow-hidden">
            <div
              className="h-full bg-amber transition-all"
              style={{ width: `${((qIndex + 1) / totalQs) * 100}%` }}
            />
          </div>

          <div className="glass rounded-lg border border-border/60 p-6 md:p-8 min-h-[280px] flex flex-col justify-between">
            <p className="font-forensic text-2xl md:text-3xl text-foreground leading-snug mb-6">
              {currentQ.text}
            </p>
            <div className="grid grid-cols-5 gap-2">
              {SCALE.map((s) => {
                const selected = answers[currentQ.id] === s.v;
                return (
                  <button
                    key={s.v}
                    onClick={() => handleAnswer(s.v)}
                    className={`px-2 py-3 rounded-md border text-xs font-medium transition-all ${
                      selected
                        ? 'border-amber bg-amber/15 text-amber'
                        : 'border-border/60 text-muted-foreground hover:border-amber/40 hover:text-foreground'
                    }`}
                  >
                    <div className="font-case text-[10px] mb-1">{s.v}</div>
                    {s.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex justify-between items-center">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setQIndex((i) => Math.max(0, i - 1))}
              disabled={qIndex === 0}
            >
              <ChevronLeft className="w-4 h-4 mr-1" />
              Back
            </Button>
            {qIndex < totalQs - 1 ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setQIndex((i) => Math.min(totalQs - 1, i + 1))}
                disabled={answers[currentQ.id] === undefined}
              >
                Next
                <ChevronRight className="w-4 h-4 ml-1" />
              </Button>
            ) : (
              <Button
                size="sm"
                onClick={() => setStep('gate')}
                disabled={!allAnswered}
                className="bg-amber text-primary-foreground hover:bg-amber/90"
              >
                Continue to Email
                <ArrowRight className="w-4 h-4 ml-1" />
              </Button>
            )}
          </div>
        </div>
      )}

      {/* EMAIL GATE */}
      {step === 'gate' && allAnswered && (
        <div className="space-y-6">
          <div className="text-center">
            <div className="inline-flex justify-center gap-2 rounded-full border border-amber/40 px-3 py-1 font-case text-xs uppercase tracking-widest text-amber">
              <ShieldCheck className="h-4 w-4" /> Your company assessment
            </div>
            <h2 className="mt-4 font-forensic text-3xl font-bold md:text-5xl">
              Where should we email your findings?
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
              Save your self-assessment below. The private public-surface report appendix requires a verified company mailbox and explicit authorization.
            </p>
          </div>
          <div className="glass space-y-4 rounded-lg border border-amber/35 p-6">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="name">Your name</Label>
                <Input id="name" value={name} onChange={(e) => setName(e.target.value)}
                  placeholder="Your name" className="mt-1" />
              </div>
              <div>
                <Label htmlFor="company">Company name</Label>
                <Input id="company" value={company} onChange={(e) => setCompany(e.target.value)}
                  placeholder="Company name" className="mt-1" />
              </div>
            </div>
            <div>
              <Label htmlFor="email">Email <span className="text-amber">*</span></Label>
              <Input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com" className="mt-1" required />
            </div>
            <Button size="lg" onClick={handleSubmitGate} disabled={submitting}
              className="w-full bg-amber text-background">
              {submitting ? "Saving your request..." : "Save My Assessment"}
              <ArrowRight className="ml-2 h-4 w-4" />
            </Button>
            <p className="text-xs leading-relaxed text-muted-foreground">
              New reports are subject to scan capacity and review. Repeat requests do not trigger another scan.
              No purchase or payment occurs.
            </p>
          </div>
        </div>
      )}

      {/* REQUEST CONFIRMATION — never invent instant report findings */}
      {step === 'result' && personalized && (
        <div role="status" className="space-y-6 py-8 text-center">
          <Mail className="mx-auto h-12 w-12 text-amber" />
          <p className="font-case text-xs uppercase text-amber">{personalized.domain}</p>
          <h2 className="font-forensic text-3xl font-bold md:text-4xl">
            {personalized.deliveryStatus === 'sent' ? 'Your findings have been emailed.' : 'Your request is saved.'}
          </h2>
          <p className="mx-auto max-w-xl leading-relaxed text-muted-foreground">
            {personalized.deliveryStatus === 'sent'
              ? `We sent the plain-language findings appendix to ${email}.`
              : personalized.deliveryStatus === 'suppressed'
                ? 'Email delivery is unavailable for this address. Contact Aetheris to arrange delivery.'
                : personalized.deliveryStatus === 'email_verification_required'
                ? 'Your self-assessment is saved. Verify your company email and confirm authorization to request the Golden Report appendix.'
                : 'Your request is recorded for review.'}
          </p>
          <p className="mx-auto max-w-xl text-sm leading-relaxed text-muted-foreground">
            {personalized.repeated ? 'We reuse the existing report for your company website. ' : ''}
            Your appendix includes the evidence, supported annual financial range, and recommended corrections.
            The complete case file remains private. Estimates are not guaranteed savings.
          </p>
          {personalized.deliveryStatus === 'email_verification_required' &&
            <a href={"/signal-capture/golden?website="+encodeURIComponent(website)} className="block rounded-lg bg-amber px-4 py-3 font-semibold text-background">Verify email and request my report</a>}
          <a href="/book" className="inline-block font-semibold text-amber underline underline-offset-4">Request a tailored scope</a>
        </div>
      )}
    </div>
  );
};

export default LeakAuditFlow;
