import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Loader2, ScanLine, FileDown, ChevronDown, ChevronRight, Download } from "lucide-react";
import { downloadForensicGoldenPdf, type ForensicReport, type Chapter } from "@/lib/generateForensicGoldenPdf";
import { BusinessXray } from "@/components/BusinessXray";
import { BrandedCreationKit, type BrandKit } from "@/components/BrandedCreationKit";
import { getAdminToken } from "@/lib/adminAuth";
import { getPortalToken } from "@/lib/portalAuth";
import { toast } from "@/hooks/use-toast";
import { describeGoldenEdgeFailure } from "@/lib/goldenEdgeFailure";
import { GoldenLeakageBanner } from "@/components/GoldenLeakageBanner";
import { GoldenEvidenceQuality, isDeliverable } from "@/components/GoldenEvidenceQuality";
import { GoldenGrowthAssets } from "@/components/GoldenGrowthAssets";
import { GoldenSourceBadge, GoldenSourceIdentity } from "@/components/GoldenSourceBadge";
import { GoldenFixPanel, chapterFixPrompt } from "@/components/GoldenFixPanel";
import { GoldenTopLeaks } from "@/components/GoldenTopLeaks";
import { GoldenFrictionIntelligence } from "@/components/GoldenFrictionIntelligence";
import { GoldenChatGPTProfile } from "@/components/GoldenChatGPTProfile";
import { GoldenCommercialIntelligence } from "@/components/GoldenCommercialIntelligence";
import { chapterAllocation, crossReferencedIn, formatUsdRange, resolveFinancialLedger, NON_PRICEABLE_CHAPTER_SLUGS } from "@/lib/goldenLedger";
import { CHAPTER_ALLOCATION_NOTE, crossReferenceNote } from "@/lib/goldenMoneyTaxonomy";
import { Wrench } from "lucide-react";
import { sanitizedGoldenReport } from "@/lib/goldenMoneySanitizer";
import { downloadTextFile } from "@/lib/goldenLibrary";
import { canDownloadSavedGoldenReport } from "@/lib/goldenReportDownloadAvailability";
import { canRecoverGoldenCheckpoint, isGoldenScanStalled } from "@/lib/goldenScanRecovery";



type Row = {
  id: string;
  target_url: string;
  company_name: string | null;
  status: string;
  report_state?: string | null;
  stage_status: Record<string, { state: string; at: string; extra?: unknown }>;
  brand_kit_status?: Record<string, { state: string; at: string; extra?: unknown }> | null;
  brand_kit?: BrandKit | null;
  report: ForensicReport | null;
  error_message: string | null;
  created_at?: string;
  updated_at?: string;
  completed_at?: string | null;
  report_source?: string | null;
  creator_name?: string | null;
  creator_email?: string | null;
  rep_code?: string | null;
};

const STAGES: { key: string; label: string }[] = [
  { key: "queued",        label: "Queued" },
  { key: "site",          label: "Site crawl + branding" },
  { key: "scan_website",  label: "Website forensics" },
  { key: "friction",      label: "Brand contradictions + friction audit" },
  { key: "crm",           label: "CRM / pipeline forensics" },
  { key: "synth",         label: "Synthesizing 14-chapter report" },
  { key: "assets",        label: "Building growth assets (brand, imagery, posts, schedule)" },
  { key: "compile",       label: "Validating report and financial ledger" },

];

const BRAND_KIT_STAGES: { key: string; label: string }[] = [
  { key: "brand_scan", label: "Brand kit scan (colors, fonts, logo)" },
  { key: "message",    label: "Positioning message" },
  { key: "imagery",    label: "On-brand hero imagery" },
  { key: "social",     label: "Per-platform social posts" },
  { key: "calendar",   label: "30-day content schedule" },
];

const SCAN_STORAGE_KEY = "aetheris:golden-report:scan-id";
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string;
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string;
const TARGET_SECONDS = 75; // reference target only, not a hard completion promise

const formatClock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

async function fetchScanRow(id: string, includeAdminHeader = true, runnerToken?: string | null): Promise<Row> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 12_000);
  try {
    const adminToken = runnerToken || (includeAdminHeader ? getAdminToken() : null);
    const r = await fetch(`${SUPABASE_URL}/functions/v1/forensic-scan-all?id=${encodeURIComponent(id)}`, {
      method: "GET",
      signal: controller.signal,
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
        ...(adminToken ? { "x-admin-token": adminToken } : {}),
      },
    });
    if (!r.ok) {
      if (r.status === 401 || r.status === 403) throw new Error("Runner access expired. Sign in again.");
      if (r.status === 404) throw new Error("Saved scan not found or not available to this session.");
      throw new Error(`Report status request failed (HTTP ${r.status}).`);
    }
    const result = (await r.json()) as Row;
    if (!result?.id) throw new Error("Report service returned an invalid status response.");
    return result;
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") throw new Error("Report status request timed out.");
    throw error;
  } finally {
    window.clearTimeout(timeout);
  }
}

/**
 * A chapter's money, straight from the ledger. The chapter's own prose is kept
 * as explanation, but the allocation of record is the ledger figure so the
 * chapter can never disagree with the cover total or the Top 10.
 */
function ChapterFinancials({
  report,
  slug,
  chapterNo,
  costing,
}: {
  report: unknown;
  slug?: string | null;
  chapterNo?: number | string | null;
  costing?: string | null;
}) {
  const ledger = resolveFinancialLedger(report as never);
  const key = String(slug || "").toLowerCase();
  const rollup = NON_PRICEABLE_CHAPTER_SLUGS.has(key);
  const alloc = rollup ? null : chapterAllocation(ledger, key);
  const crossRefs = rollup ? [] : crossReferencedIn(ledger, key);

  return (
    <div>
      <div className="text-[10px] font-mono font-bold text-amber-500 tracking-widest mb-1">COST (USD)</div>
      {rollup ? (
        <p className="text-xs text-muted-foreground">
          This chapter summarises leaks priced in other chapters. It carries no separate total
          {ledger.overall
            ? ` — the report total is ${formatUsdRange(ledger.overall.annual_low, ledger.overall.annual_high)} per year.`
            : "."}
        </p>
      ) : (
        <>
          <div className="font-mono text-sm text-red-400 mb-1">
            {alloc ? `${formatUsdRange(alloc.annual_low, alloc.annual_high)} / year` : "Not priced"}
          </div>
          {alloc && (
            <p className="text-[10px] text-muted-foreground mb-1">{CHAPTER_ALLOCATION_NOTE}</p>
          )}
        </>
      )}
      {crossRefs.map((x) => (
        <div key={x.leak_id} className="text-xs text-muted-foreground">
          {x.title} — {crossReferenceNote(chapterNo ?? slug ?? "")}
        </div>
      ))}
      {costing && (
        <div className="whitespace-pre-wrap leading-relaxed text-foreground/90 mt-1">{costing}</div>
      )}
    </div>
  );
}


export function ForensicScanAllPanel({ initialScanId, initialUrl = "", initialCompany = "", standalone = false, canStartScan = true, runnerToken, onRunnerUnauthorized, autoStart = false, showScanForm = true }: { initialScanId?: string | null; initialUrl?: string; initialCompany?: string; standalone?: boolean; canStartScan?: boolean; runnerToken?: string | null; onRunnerUnauthorized?: () => void; autoStart?: boolean; showScanForm?: boolean } = {}) {
  const [url, setUrl] = useState(initialUrl);
  const [company, setCompany] = useState(initialCompany);
  const [scanId, setScanId] = useState<string | null>(() => {
    if (initialScanId) return initialScanId;

    // Prefer ?scan=<id> in the URL so shareable Golden Report links open the
    // matching case file directly. Fall back to sessionStorage.
    try {
      if (typeof window !== "undefined") {
        const q = new URLSearchParams(window.location.search).get("scan");
        if (q) {
          try { sessionStorage.setItem(SCAN_STORAGE_KEY, q); } catch { /* ignore */ }
          return q;
        }
      }
      return sessionStorage.getItem(SCAN_STORAGE_KEY);
    } catch { return null; }
  });
  const [row, setRow] = useState<Row | null>(null);
  const [busy, setBusy] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const [pollFailures, setPollFailures] = useState(0);
  const [lastPollError, setLastPollError] = useState<string | null>(null);
  const [pollCycle, setPollCycle] = useState(0);
  const [reusedScan, setReusedScan] = useState(false);
  const [open, setOpen] = useState<Record<number, boolean>>({});
  const [fixOpen, setFixOpen] = useState(false);
  const [fixSeed, setFixSeed] = useState<string | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const pollRef = useRef<number | null>(null);
  const startedAtRef = useRef<number | null>(null);

  // A parent (e.g. the embeddable /golden-report/run page) can start a scan
  // asynchronously and hand us the id after mount — adopt it when it arrives.
  useEffect(() => {
    if (initialScanId) setScanId((cur) => (cur === initialScanId ? cur : initialScanId));
  }, [initialScanId]);


  const isAdmin = !standalone && !!(runnerToken || getAdminToken());
  // Standalone scans still use the server-issued runner credential, but never
  // disclose internal admin or rep metadata in the white-label interface.
  const runnerAdminToken = runnerToken || getAdminToken();
  const headers: Record<string, string> = runnerAdminToken
    ? { "x-admin-token": runnerAdminToken }
    : standalone ? {} : { "x-portal-token": getPortalToken() || "" };

  async function startScan(forceNew = false) {
    if (!canStartScan) return;
    if (!url.trim()) { toast({ title: "Enter a URL", variant: "destructive" }); return; }
    setBusy(true);
    setReusedScan(false);
    setPollFailures(0);
    setLastPollError(null);
    setScanId(null); setRow(null);
    try { sessionStorage.removeItem(SCAN_STORAGE_KEY); } catch { /* ignore */ }
    try {
      const { data, error } = await supabase.functions.invoke("forensic-scan-all", {
        body: { url: url.trim(), company: company.trim() || undefined, force_new: forceNew || undefined },
        headers,
      });
      if (error) throw error;
      if (!data?.scan_id) throw new Error("No scan id returned");
      setReusedScan(Boolean(data.reused));
      startedAtRef.current = data.reused ? null : Date.now();
      setElapsedSec(0);
      try { sessionStorage.setItem(SCAN_STORAGE_KEY, data.scan_id); } catch { /* ignore */ }
      setScanId(data.scan_id);
    } catch (e) {
      const detail = await describeGoldenEdgeFailure(e, "scan-start");
      if (detail.authorizationRequired) onRunnerUnauthorized?.();
      toast({ title: "Golden Report could not start", description: detail.message, variant: "destructive" });
    } finally { setBusy(false); }
  }

  // The standalone two-URL workspace starts scans only after an explicit URL form submit.
  // Guard against React StrictMode effect replay and never auto-start a shared report.
  const autoStartOnce = useRef(false);
  useEffect(() => {
    if (!autoStart || !canStartScan || !initialUrl || initialScanId || autoStartOnce.current) return;
    autoStartOnce.current = true;
    void startScan(false);
    // These values are immutable over a single mounted scan instance.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStart, canStartScan, initialUrl, initialScanId]);

  // poll
  useEffect(() => {
    if (!scanId) return;
    let stopped = false;
    if (!startedAtRef.current) startedAtRef.current = Date.now();
    const tick = async () => {
      try {
        const data = await fetchScanRow(scanId, !standalone, runnerToken);
        if (stopped) return;
        setPollFailures(0);
        setLastPollError(null);
        setRow(data);
        const createdAt = data.created_at ? new Date(data.created_at).getTime() : NaN;
        const completedAt = data.completed_at ? new Date(data.completed_at).getTime() : NaN;
        if (Number.isFinite(createdAt)) startedAtRef.current = createdAt;
        const endAt = Number.isFinite(completedAt) ? completedAt : Date.now();
        setElapsedSec(Math.max(0, Math.floor((endAt - (startedAtRef.current || Date.now())) / 1000)));
        const r = data.report;
        if (r?.chapters?.length) {
          setOpen((prev) => {
            if (Object.keys(prev).length >= r.chapters!.length) return prev;
            const next: Record<number, boolean> = {};
            for (const c of r.chapters!) next[c.no] = true;
            return next;
          });
        }
        if (data.status === "completed") {
          try { sessionStorage.removeItem(SCAN_STORAGE_KEY); } catch { /* ignore */ }
          return;
        }
        // Keep failed scan IDs in this browser so a saved checkpoint can be
        // resumed after a refresh, without a duplicate paid scan.
        if (data.status === "failed") return;
      } catch (error) {
        if (stopped) return;
        setPollFailures((count) => Math.min(count + 1, 100));
        setLastPollError(error instanceof Error ? error.message : "The report service did not respond.");
      }
      if (!stopped) pollRef.current = window.setTimeout(tick, 3000) as unknown as number;
    };
    tick();
    return () => {
      stopped = true;
      if (pollRef.current) window.clearTimeout(pollRef.current);
    };
  }, [scanId, pollCycle]);

  useEffect(() => {
    if (!scanId || row?.status === "completed" || row?.status === "failed") return;
    const timer = window.setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - (startedAtRef.current || Date.now())) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [scanId, row?.status]);


  const stageState = (key: string) => row?.stage_status?.[key]?.state || (scanId ? "pending" : "");
  // Render-time financial gate: structured fields and prose are reconciled to
  // the canonical ledger before ANYTHING (screen, PDF, advisor) sees them.
  const report = useMemo(
    () => (row?.report ? (sanitizedGoldenReport(row.report as never) as ForensicReport) : null),
    [row?.report],
  );
  // Completed report data is persisted separately from its validation status.
  // Validation decides whether a PDF is verified, never whether a saved
  // report can be downloaded. Reuse one path for all three PDF formats.
  const downloadSavedPdf = (profile: "executive" | "complete" | "data_appendix") => {
    if (!canDownloadSavedGoldenReport(row?.report) || !report) {
      toast({ title: "Saved report unavailable", description: "No completed report content is loaded yet.", variant: "destructive" });
      return;
    }
    const verified = isDeliverable(report);
    try {
      downloadForensicGoldenPdf({
        report: row.report as ForensicReport,
        company: row.company_name || row.target_url,
        url: row.target_url,
        scanId: row.id,
        generatedAt: row.completed_at ? new Date(row.completed_at) : undefined,
        profile,
        whiteLabel: standalone,
        archivalCopy: verified ? undefined : {
          valid: false,
          state: row.report_state || report.compiler?.state || "needs_review",
        },
      });
      if (!standalone && profile === "executive") {
        void import("@/lib/goldenReportTracking")
          .then(({ trackGoldenReportEvent }) => trackGoldenReportEvent(row.id, "pdf_download"))
          .catch(() => undefined);
      }
    } catch (e) {
      toast({ title: "PDF download failed", description: e instanceof Error ? e.message : "Could not export saved report.", variant: "destructive" });
    }
  };

  // The live advisor appears with the finished report so the user can ask about
  // it right there instead of hunting for a chat page.
  const autoOpened = useRef(false);
  useEffect(() => {
    if (!standalone && report && !autoOpened.current && typeof window !== "undefined" && window.innerWidth >= 1024) {
      autoOpened.current = true;
      setFixOpen(true);
    }
  }, [report]);
  const chapters: Chapter[] = report?.chapters || [];
  const completedStages = STAGES.filter((s) => ["done", "skipped"].includes(stageState(s.key))).length;
  const activeStage = STAGES.find((s) => stageState(s.key) === "running") || null;
  const progressPct = row?.status === "completed"
    ? 100
    : row?.status === "failed"
      ? Math.max(12, Math.round((completedStages / STAGES.length) * 100))
      : stageState("compile") === "running" || row?.status === "finalizing"
        ? 92
        : stageState("compile") === "done"
          ? 98
          : Math.max(8, Math.min(88, Math.round((completedStages / (STAGES.length - 1)) * 88)));
  // Asset generation now belongs to the isolated finalizer, not the initial
  // worker. A finished synthesis alone is enough to recover a saved checkpoint.
  // Old pre-checkpoint scans containing only the preliminary template must not
  // claim they can resume real synthesis without a new scan.
  const canRecoverSavedCheckpoint = canRecoverGoldenCheckpoint(row);
  const staleFinalization = isGoldenScanStalled(row) || canRecoverSavedCheckpoint;
  const canResumeWithCurrentSession = isAdmin || Boolean(runnerToken);
  async function recoverReport() {
    if (!scanId || !canResumeWithCurrentSession || recovering) return;
    setRecovering(true);
    try {
      const { data, error } = await supabase.functions.invoke("forensic-scan-all", {
        body: { action: "finalize", scan_id: scanId, confirm_saved_retry: true },
        headers: runnerAdminToken ? { "x-admin-token": runnerAdminToken } : {},
      });
      if (error || data?.error) throw new Error(data?.error || error?.message || "Could not resume finalization");
      setPollFailures(0);
      setLastPollError(null);
      setPollCycle((cycle) => cycle + 1);
      toast({ title: "Finalization restarted", description: "The saved research is being validated without running another paid website scan." });
    } catch (error) {
      toast({ title: "Finalization recovery unavailable", description: error instanceof Error ? error.message : "Please contact an administrator.", variant: "destructive" });
    } finally {
      setRecovering(false);
    }
  }

  return (
    <div className="space-y-4">
      {canStartScan && showScanForm && <Card className="p-4 bg-card border-border">
        <div className="flex items-center gap-2 mb-3">
          <ScanLine className="w-4 h-4 text-amber-500" />
          <h3 className="font-semibold tracking-wide">Forensic Scan All — Golden Report</h3>
        </div>
        <p className="text-xs text-muted-foreground mb-3">
          Runs every diagnostic against one target: site crawl, SEO, brand contradictions, friction vocabulary,
          {standalone ? "and public-facing pipeline signals." : "and (when connected) pipeline forensics."} Builds a 14-chapter Smart PDF you can search or ask questions of.
        </p>
        <div className="grid sm:grid-cols-2 gap-2 mb-3">
          <Input placeholder="Target URL (https://example.com)" value={url} onChange={(e) => setUrl(e.target.value)} />
          <Input placeholder="Company name (optional)" value={company} onChange={(e) => setCompany(e.target.value)} />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void startScan(false)} disabled={busy || (!!scanId && row?.status !== "completed" && row?.status !== "failed")} className="bg-amber-500 text-black hover:bg-amber-400">
            {busy ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <ScanLine className="w-4 h-4 mr-2" />}
            Run Scan All
          </Button>
          {isAdmin && (
            <Button
              variant="outline"
              onClick={() => void startScan(true)}
              disabled={busy || (!!scanId && row?.status !== "completed" && row?.status !== "failed")}
              className="border-amber-500/50 text-amber-400"
            >
              Run fresh scan
            </Button>
          )}
        </div>
      </Card>}

      {reusedScan && scanId && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3">
          <p className="text-sm font-semibold text-amber-300">Saved Golden Report loaded</p>
          <p className="mt-1 text-xs text-muted-foreground">
            A completed report already exists for this domain, so Aetheris reused it instead of spending credits on a duplicate scan.
            {row?.created_at ? ` Original report: ${new Date(row.created_at).toLocaleString()}.` : ""}
          </p>
          {isAdmin && (
            <button
              type="button"
              onClick={() => void startScan(true)}
              className="mt-2 text-xs font-semibold text-amber-300 underline underline-offset-4"
            >
              Run a fresh scan instead
            </button>
          )}
        </div>
      )}

      {scanId && (
        <Card className="p-4 bg-card border-border">
          <div className="flex items-center justify-between mb-3">
            <h4 className="font-mono text-xs uppercase tracking-wider text-muted-foreground">Progress</h4>
            {row?.status && row.status !== "completed" && row.status !== "failed" && (
              <span className="font-mono text-[10px] uppercase tracking-widest text-amber-500">
                {formatClock(elapsedSec)} elapsed
              </span>
            )}
          </div>
          {pollFailures >= 3 && (
            <div role="alert" className="mb-4 rounded-md border border-red-500/50 bg-red-500/10 p-3 text-sm text-red-300">
              The report is not responding. Progress may be outdated. {lastPollError}
              <span className="block text-xs mt-1">The screen will keep checking. Do not restart the paid scan while the status is unknown.</span>
            </div>
          )}
          <div className="mb-4 space-y-2">
            <div className="h-2 rounded-full bg-muted overflow-hidden border border-border">
              <div className="h-full bg-amber-500 transition-all duration-500" style={{ width: `${progressPct}%` }} />
            </div>
            <div className="flex items-center justify-between gap-3 font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
              <span>{activeStage ? activeStage.label : row?.status === "completed" ? "Report complete" : row?.status === "failed" ? "Stopped" : "Initializing"}</span>
              <span>{progressPct}%</span>
            </div>
          </div>
          <ul className="space-y-1.5">
            {STAGES.map((s) => {
              const st = stageState(s.key);
              const stamp = row?.stage_status?.[s.key]?.at;
              const dot =
                st === "done" ? "bg-green-500" :
                st === "running" ? "bg-amber-500 animate-pulse" :
                st === "skipped" ? "bg-zinc-500" : "bg-zinc-700";
              return (
                <li key={s.key} className="flex items-center gap-2 text-sm">
                  <span className={`w-2 h-2 rounded-full ${dot}`} />
                  <span>{s.label}</span>
                  {st === "skipped" && <span className="text-xs text-muted-foreground">(skipped)</span>}
                  {st === "running" && <Loader2 className="w-3 h-3 animate-spin text-amber-500" />}
                  {stamp && st !== "pending" && (
                    <span className="ml-auto font-mono text-[10px] text-muted-foreground">
                      {new Date(stamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
          {row?.status !== "completed" && row?.status !== "failed" && (
            <p className="mt-3 text-xs text-muted-foreground leading-relaxed">
              Fast mode is active: slow outside detectors are capped, then the report finalizes from the evidence already captured.
              The estimate depends on actual research and finalization time; slow optional detectors are capped.
            </p>
          )}
          {staleFinalization && (
            <div role="alert" className="mt-3 space-y-2 border border-amber-600/50 bg-amber-500/10 p-3 text-sm">
              <p>{canRecoverSavedCheckpoint
                ? "This report stopped before finalization. Its saved research can be compiled without a second website crawl or AI synthesis."
                : "The scan has not updated for several minutes. No complete synthesis checkpoint is available to resume. Do not run a fresh scan unless you approve another paid research pass."}</p>
              {canResumeWithCurrentSession && canRecoverSavedCheckpoint && <Button type="button" variant="outline" disabled={recovering} onClick={() => void recoverReport()}>
                {recovering ? "Resuming..." : "Resume finalization from saved evidence"}
              </Button>}
              {!canResumeWithCurrentSession && canRecoverSavedCheckpoint && <p>Sign in as an authorized Aetheris runner to resume this report.</p>}
            </div>
          )}
          {row?.status === "completed" && (
            <p className="mt-3 text-xs text-green-500 font-mono uppercase tracking-widest">
              Complete in {formatClock(elapsedSec)}. Report unlocked below.
            </p>
          )}
          {row?.status === "failed" && (
            <p className="mt-3 text-sm text-red-400">Failed: {row.error_message}</p>
          )}
        </Card>
      )}

      {scanId && (
        <Card className="p-4 bg-card border-border">
          <div className="flex items-center gap-2 mb-3">
            <span className="text-amber-500 text-lg">✦</span>
            <h4 className="font-mono text-xs uppercase tracking-wider text-muted-foreground">Branded Creation Kit · Progress</h4>
          </div>
          <ul className="space-y-1.5">
            {BRAND_KIT_STAGES.map((s) => {
              const st = row?.brand_kit_status?.[s.key]?.state || "pending";
              const stamp = row?.brand_kit_status?.[s.key]?.at;
              const dot =
                st === "done" ? "bg-green-500" :
                st === "running" ? "bg-amber-500 animate-pulse" :
                st === "failed" ? "bg-red-500" : "bg-zinc-700";
              return (
                <li key={s.key} className="flex items-center gap-2 text-sm">
                  <span className={`w-2 h-2 rounded-full ${dot}`} />
                  <span>{s.label}</span>
                  {st === "running" && <Loader2 className="w-3 h-3 animate-spin text-amber-500" />}
                  {st === "failed" && <span className="text-xs text-red-400">(failed)</span>}
                  {stamp && st !== "pending" && (
                    <span className="ml-auto font-mono text-[10px] text-muted-foreground">
                      {new Date(stamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="mt-3 text-xs text-muted-foreground leading-relaxed">
            One URL. Full company report <span className="text-amber-500">and</span> a fully branded content kit — positioning message, hero imagery, per-platform social posts with hashtags, and a 30-day schedule.
          </p>
        </Card>
      )}

      {row?.brand_kit && (
        <BrandedCreationKit kit={row.brand_kit} company={row.company_name || row.target_url} report={report as unknown as Record<string, unknown> | null} targetUrl={row.target_url} />
      )}

      {report && row && (
        <Card className="p-0 bg-card border-border overflow-hidden">
          <div className="p-5 pb-0 space-y-4">
            <GoldenLeakageBanner report={report} />
            <GoldenEvidenceQuality report={report} />
          </div>
          <div className="p-5 border-b border-border bg-gradient-to-b from-amber-500/5 to-transparent">
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div className="min-w-0">
                <div className="font-mono text-[10px] uppercase tracking-widest text-amber-500 mb-1">
                  Case File · Forensic Golden Report
                </div>
                <h4 className="font-serif text-xl font-bold truncate">{row.company_name || row.target_url}</h4>
                {isAdmin && (
                  <div className="flex items-center gap-2 flex-wrap mt-1">
                    <GoldenSourceBadge source={row.report_source} />
                    <GoldenSourceIdentity scan={row} admin />
                  </div>
                )}
                {standalone ? (
                  <span className="text-xs text-muted-foreground font-mono break-all">{row.target_url}</span>
                ) : (
                  <a href={row.target_url} target="_blank" rel="noreferrer" className="text-xs text-muted-foreground font-mono hover:text-amber-500 break-all">{row.target_url}</a>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  title={isDeliverable(report)
                    ? "Executive PDF: concise client deliverable"
                    : "Executive PDF: historical copy, prominently marked unverified"}
                  disabled={!canDownloadSavedGoldenReport(row.report)}
                  onClick={() => downloadSavedPdf("executive")}
                  className="bg-amber-500 text-black hover:bg-amber-400"
                >
                  <FileDown className="w-4 h-4 mr-1" /> Executive PDF

                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  title="Full saved report PDF, including historical reports requiring review."
                  disabled={!canDownloadSavedGoldenReport(row.report)}
                  onClick={() => downloadSavedPdf("complete")}
                >
                  <FileDown className="w-4 h-4 mr-1" /> Complete
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  title="Financial ledger and reconciliation PDF, labeled unverified when necessary."
                  disabled={!canDownloadSavedGoldenReport(row.report)}
                  onClick={() => downloadSavedPdf("data_appendix")}
                >
                  <FileDown className="w-4 h-4 mr-1" /> Appendix
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  title="Lossless copy of the original saved report data. Available even if the PDF validation gate is blocked."
                  onClick={() => {
                    downloadTextFile(`golden-report-${row.id}-source.json`, JSON.stringify({
                      scan_id: row.id,
                      company: row.company_name,
                      target_url: row.target_url,
                      completed_at: row.completed_at ?? null,
                      report_state: row.report_state ?? null,
                      status: row.status,
                      report: row.report,
                    }, null, 2), "application/json");
                  }}
                >
                  <Download className="w-4 h-4 mr-1" /> Source JSON
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => { setFixSeed(null); setFixOpen(true); }}
                >
                  <Wrench className="w-4 h-4 mr-1" /> Fix this for me
                </Button>

              </div>
            </div>
            {!isDeliverable(report) && (
              <p className="mt-3 text-xs text-red-400">
                This saved report needs evidence review. Executive, Complete, and Appendix PDFs remain downloadable
                as historical copies marked unverified. No re-scan is required to download the saved report.
              </p>
            )}
          </div>




          {(report as { synth_fallback?: { degraded?: boolean; chapters_fallback?: unknown[]; chapters_total?: number } }).synth_fallback?.degraded && (
            <div className="px-5 pt-5">
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3">
                <div className="font-mono text-[10px] uppercase tracking-widest text-amber-400 mb-1">
                  Degraded — AI synthesis unavailable
                </div>
                <p className="text-xs text-muted-foreground">
                  {(report as { synth_fallback?: { chapters_fallback?: unknown[]; chapters_total?: number } }).synth_fallback?.chapters_fallback?.length ?? 0}
                  {" of "}
                  {(report as { synth_fallback?: { chapters_total?: number } }).synth_fallback?.chapters_total ?? 14}
                  {" chapters fell back to template benchmark text instead of scan evidence. Re-run this scan before sending it to a client."}
                </p>
              </div>
            </div>
          )}

          <div className="p-5 space-y-6">

            <section>
              <div className="text-[10px] font-mono uppercase tracking-widest text-amber-500 mb-2">Executive Summary</div>
              <div className="text-sm leading-relaxed whitespace-pre-wrap text-foreground/90">{report.executive_summary}</div>
            </section>

            <GoldenCommercialIntelligence value={(report as unknown as Record<string,unknown>).commercial_intelligence} company={row.company_name || row.target_url} staff={isAdmin} />

            <GoldenChatGPTProfile
              value={(report as unknown as Record<string,unknown>).chatgpt_business_profile}
              targetUrl={row.target_url}
              scanId={row.id}
              adminToken={row.status==="completed" ? runnerAdminToken : null}
              endpoint={SUPABASE_URL + "/functions/v1/forensic-scan-all"}
              anonKey={SUPABASE_ANON_KEY}
              onSaved={async()=>setRow(await fetchScanRow(row.id,!standalone,runnerToken))}
            />

            {/* Canonical Top 10 — reads the Financial Leak Ledger, never its own math. */}
            <GoldenTopLeaks report={report as never} />

            {/* Four evidence-led friction models use the saved findings; no new scans or costs. */}
            <GoldenFrictionIntelligence
              report={report}
              scanId={row.id}
              onInvestigate={(prompt) => { setFixSeed(prompt); setFixOpen(true); }}
            />

            {/* Additive Business X-Ray: reads existing findings only; failure never blocks the report. */}
            <BusinessXray report={report} />


            <GoldenGrowthAssets
              deliverables={report.deliverables}
              company={row.company_name || row.target_url}
              targetUrl={row.target_url}
              report={report as unknown as Record<string, unknown>}
            />



            <section>
              <div className="flex items-center justify-between mb-2">
                <div className="text-[10px] font-mono uppercase tracking-widest text-amber-500">Chapters · {chapters.length}</div>
                <div className="flex gap-1">
                  <button
                    onClick={() => setOpen(Object.fromEntries(chapters.map((c) => [c.no, true])))}
                    className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground hover:text-amber-500 px-2 py-1"
                  >Expand all</button>
                  <button
                    onClick={() => setOpen({})}
                    className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground hover:text-amber-500 px-2 py-1"
                  >Collapse all</button>
                </div>
              </div>

              <div className="space-y-2">
                {chapters.map((c) => {
                  const isOpen = !!open[c.no];
                  const chapterMd = () => {
                    const lines: string[] = [];
                    lines.push(`# CH${String(c.no).padStart(2, "0")} — ${c.title}`);
                    lines.push("");
                    if (c.verdict) { lines.push(`> ${c.verdict}`); lines.push(""); }
                    if (c.what_we_found) { lines.push(`## What we found\n\n${c.what_we_found}\n`); }
                    if (c.why_its_leaking) { lines.push(`## Why it's leaking\n\n${c.why_its_leaking}\n`); }
                    if (c.what_its_costing) { lines.push(`## Cost (USD)\n\n${c.what_its_costing}\n`); }
                    if (c.what_to_do) {
                      lines.push(`## What to do\n`);
                      (["this_week","this_month","this_quarter"] as const).forEach(k => {
                        if (c.what_to_do?.[k]?.length) {
                          lines.push(`### ${k.replace("_"," ")}`);
                          for (const a of c.what_to_do![k]!) lines.push(`- ${a}`);
                          lines.push("");
                        }
                      });
                    }
                    if (c.evidence?.length) {
                      lines.push(`## Evidence`);
                      for (const e of c.evidence) lines.push(`- **${e.label}:** ${e.value}`);
                    }
                    return lines.join("\n");
                  };
                  const downloadChapter = () => {
                    const md = chapterMd();
                    const stamp = new Date().toISOString().slice(0, 10);
                    const safe = c.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || `chapter-${c.no}`;
                    const blob = new Blob([md], { type: "text/markdown" });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement("a");
                    a.href = url;
                    a.download = `golden-ch${String(c.no).padStart(2, "0")}-${safe}-${stamp}.md`;
                    document.body.appendChild(a); a.click(); document.body.removeChild(a);
                    URL.revokeObjectURL(url);
                  };
                  return (
                    <div key={c.no} className="border border-border rounded-md bg-muted/10 overflow-hidden">
                      <div className="w-full flex items-center justify-between px-4 py-2.5 hover:bg-muted/30 transition-colors">
                        <button
                          className="flex items-center gap-3 min-w-0 flex-1 text-left"
                          onClick={() => setOpen((p) => ({ ...p, [c.no]: !isOpen }))}
                        >
                          <span className="font-mono text-amber-500 text-[10px] shrink-0">CH{String(c.no).padStart(2, "0")}</span>
                          <span className="font-serif font-semibold truncate">{c.title}</span>
                        </button>
                        <div className="flex items-center gap-1 shrink-0 ml-2">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setFixSeed(chapterFixPrompt(c, row.company_name || row.target_url));
                              setFixOpen(true);
                            }}
                            title="Fix this chapter now"
                            className="flex items-center gap-1 px-2 py-1 rounded border border-amber-500/40 text-[10px] font-mono uppercase tracking-wider text-amber-500 hover:bg-amber-500/10 transition-colors"
                          >
                            <Wrench className="w-3 h-3" /> Fix this now
                          </button>
                          <button
                            onClick={(e) => { e.stopPropagation(); downloadChapter(); }}
                            title="Download this chapter"
                            className="p-1.5 rounded hover:bg-amber-500/10 text-muted-foreground hover:text-amber-500 transition-colors"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                          {isOpen ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                        </div>
                      </div>
                      {isOpen && (
                        <div className="px-4 py-3 border-t border-border text-sm space-y-3 bg-background/40">
                          {c.verdict && (
                            <div className="border-l-2 border-red-500/60 pl-3 py-1 text-red-400 italic text-sm">{c.verdict}</div>
                          )}
                          {c.what_we_found && (
                            <div>
                              <div className="text-[10px] font-mono font-bold text-amber-500 tracking-widest mb-1">WHAT WE FOUND</div>
                              <div className="whitespace-pre-wrap leading-relaxed text-foreground/90">{c.what_we_found}</div>
                            </div>
                          )}
                          {c.why_its_leaking && (
                            <div>
                              <div className="text-[10px] font-mono font-bold text-amber-500 tracking-widest mb-1">WHY IT'S LEAKING</div>
                              <div className="whitespace-pre-wrap leading-relaxed text-foreground/90">{c.why_its_leaking}</div>
                            </div>
                          )}
                          <ChapterFinancials report={report as never} slug={c.slug} chapterNo={c.no} costing={c.what_its_costing} />
                          {c.what_to_do && (
                            <div>
                              <div className="text-[10px] font-mono font-bold text-amber-500 tracking-widest mb-1">WHAT TO DO</div>
                              <div className="grid sm:grid-cols-3 gap-3">
                                {(["this_week","this_month","this_quarter"] as const).map((k) => (
                                  c.what_to_do?.[k]?.length ? (
                                    <div key={k} className="border border-border rounded p-2 bg-muted/20">
                                      <div className="text-[10px] font-mono uppercase text-muted-foreground mb-1">{k.replace("_"," ")}</div>
                                      <ul className="list-disc ml-4 space-y-0.5 text-sm">
                                        {c.what_to_do![k]!.map((a, i) => <li key={i}>{a}</li>)}
                                      </ul>
                                    </div>
                                  ) : null
                                ))}
                              </div>
                            </div>
                          )}
                          {c.evidence?.length ? (
                            <div>
                              <div className="text-[10px] font-mono font-bold text-amber-500 tracking-widest mb-1">EVIDENCE</div>
                              <ul className="font-mono text-xs space-y-0.5 bg-black/30 border border-border rounded p-2">
                                {c.evidence.map((e, i) => (
                                  <li key={i}><span className="text-muted-foreground">{e.label}:</span> {e.value}</li>
                                ))}
                              </ul>
                            </div>
                          ) : null}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        </Card>
      )}
      {fixOpen && row && report && (
        <GoldenFixPanel
          scanId={row.id}
          report={report}
          company={row.company_name || row.target_url}
          seed={fixSeed}
          whiteLabel={standalone}
          onClose={() => setFixOpen(false)}
        />
      )}
    </div>
  );
}

export default ForensicScanAllPanel;

