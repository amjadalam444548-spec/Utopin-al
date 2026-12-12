import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  FileArchive,
  FolderCheck,
  Loader2,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { apiRequest } from '../api';
import { UtopianZipExportResult } from '../types';

interface AndroidZipExportModalProps {
  open: boolean;
  autoStartSignal: number;
  onClose: () => void;
  onExportComplete?: () => void;
}

type ExportPhase = 'idle' | 'preparing' | 'validating' | 'packaging' | 'downloading' | 'complete' | 'error';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function AndroidZipExportModal({
  open,
  autoStartSignal,
  onClose,
  onExportComplete,
}: AndroidZipExportModalProps) {
  const [phase, setPhase] = useState<ExportPhase>('idle');
  const [progress, setProgress] = useState(0);
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [exportResult, setExportResult] = useState<UtopianZipExportResult | null>(null);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [checksExpanded, setChecksExpanded] = useState(false);

  const lastTriggeredSignalRef = useRef<number>(0);
  const blobUrlRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      if (blobUrlRef.current) {
        URL.revokeObjectURL(blobUrlRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (open && autoStartSignal > 0 && autoStartSignal !== lastTriggeredSignalRef.current) {
      lastTriggeredSignalRef.current = autoStartSignal;
      void runExportPipeline();
    }
  }, [open, autoStartSignal]);

  function triggerBrowserDownload(href: string, filename: string) {
    const link = document.createElement('a');
    link.href = href;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  async function downloadArchiveWithProgress(url: string, filename: string, expectedBytes: number): Promise<string> {
    const response = await fetch(url);
    if (!response.ok) {
      let msg = `Download failed (${response.status})`;
      try {
        const err = (await response.json()) as { error?: string };
        if (err.error) msg = err.error;
      } catch {
        // ignore parse failure
      }
      throw new Error(msg);
    }

    const total = Number(response.headers.get('Content-Length')) || expectedBytes || 0;
    const reader = response.body?.getReader();

    let blob: Blob;
    if (!reader) {
      blob = await response.blob();
      setProgress(100);
    } else {
      const chunks: Uint8Array[] = [];
      let received = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          received += value.byteLength;
          if (total > 0) {
            const pct = Math.min(99, 75 + Math.round((received / total) * 24));
            setProgress(pct);
            setStatusMessage(
              `Downloading ${filename} (${formatBytes(received)} of ${formatBytes(total)})...`
            );
          }
        }
      }
      const combined = new Uint8Array(received);
      let offset = 0;
      for (const chunk of chunks) {
        combined.set(chunk, offset);
        offset += chunk.byteLength;
      }
      blob = new Blob([combined], { type: 'application/zip' });
      setProgress(100);
    }

    if (blobUrlRef.current) {
      URL.revokeObjectURL(blobUrlRef.current);
    }
    const nextUrl = URL.createObjectURL(blob);
    blobUrlRef.current = nextUrl;
    setBlobUrl(nextUrl);
    triggerBrowserDownload(nextUrl, filename);
    return nextUrl;
  }

  async function runExportPipeline() {
    setErrorMessage(null);
    setPhase('preparing');
    setProgress(15);
    setStatusMessage('Preparing Utopian AI Android project structure and Gradle files...');

    try {
      setPhase('validating');
      setProgress(35);
      setStatusMessage('Validating Capacitor, AndroidManifest, SDK config, icons, and GitHub Actions...');

      const prepared = await apiRequest<UtopianZipExportResult>('/api/studio/android-export/prepare', {
        method: 'POST',
        body: JSON.stringify({}),
      });

      setExportResult(prepared);
      setPhase('packaging');
      setProgress(70);
      setStatusMessage(
        `Archive ready (${prepared.totalFilesIncluded} files, ${formatBytes(prepared.zipSizeBytes)}). Starting download...`
      );

      setPhase('downloading');
      await downloadArchiveWithProgress(
        prepared.downloadUrl,
        prepared.zipFilename,
        prepared.zipSizeBytes
      );

      setPhase('complete');
      setProgress(100);
      setStatusMessage(
        prepared.validation.isReadyForExport
          ? `${prepared.zipFilename} downloaded and verified for GitHub Actions APK/AAB builds.`
          : `${prepared.zipFilename} downloaded, but validation flagged ${prepared.validation.missingFiles.length} missing file(s).`
      );
      onExportComplete?.();
    } catch (err) {
      setPhase('error');
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to prepare and download the Android project ZIP.'
      );
    }
  }

  async function handleManualDownloadClick() {
    if (!exportResult) return;
    if (blobUrl) {
      triggerBrowserDownload(blobUrl, exportResult.zipFilename);
      return;
    }
    try {
      setPhase('downloading');
      setProgress(80);
      await downloadArchiveWithProgress(
        exportResult.downloadUrl,
        exportResult.zipFilename,
        exportResult.zipSizeBytes
      );
      setPhase('complete');
      setProgress(100);
    } catch (err) {
      setPhase('error');
      setErrorMessage(err instanceof Error ? err.message : 'Download failed.');
    }
  }

  if (!open) return null;

  const isWorking =
    phase === 'preparing' ||
    phase === 'validating' ||
    phase === 'packaging' ||
    phase === 'downloading';

  const v = exportResult?.validation;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="android-zip-export-title"
    >
      <div className="bg-white border border-slate-200 rounded-2xl shadow-xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
              <FileArchive className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="android-zip-export-title"
                className="font-display text-base font-bold text-slate-900 truncate"
              >
                Utopian AI Android Project ZIP Export
              </h2>
              <p className="text-xs text-slate-500 truncate">
                GitHub-ready Capacitor Android source, Gradle wrapper, and APK/AAB CI workflows
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close export report"
            className="w-8 h-8 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-5">
          {/* Progress & Status Banner */}
          <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                {isWorking && <Loader2 className="w-4 h-4 text-emerald-600 animate-spin shrink-0" />}
                {phase === 'complete' && (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                )}
                {phase === 'error' && <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />}
                <span className="text-xs font-semibold text-slate-900 truncate">
                  {phase === 'error'
                    ? 'Export Failed'
                    : phase === 'complete'
                    ? 'Export & Download Complete'
                    : 'Preparing Android Project ZIP'}
                </span>
              </div>
              <span className="text-xs font-mono font-semibold text-slate-700 tabular-nums shrink-0">
                {progress}%
              </span>
            </div>

            <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
              <div
                className={`h-full transition-all duration-300 ${
                  phase === 'error' ? 'bg-red-500' : 'bg-emerald-600'
                }`}
                style={{ width: `${progress}%` }}
              />
            </div>

            {errorMessage ? (
              <div className="text-xs text-red-700 flex items-center justify-between gap-3 pt-1">
                <span>{errorMessage}</span>
                <button
                  type="button"
                  onClick={() => void runExportPipeline()}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white font-semibold shrink-0 cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  Retry
                </button>
              </div>
            ) : (
              <p className="text-xs text-slate-600">{statusMessage}</p>
            )}
          </div>

          {/* ZIP Export Report */}
          {exportResult && v && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                  <FolderCheck className="w-4 h-4 text-emerald-600" />
                  ZIP Export Report
                </h3>
                <span className="text-xs font-mono text-slate-500">
                  {v.applicationId} · v{v.versionName} ({v.versionCode})
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-3.5 rounded-xl border border-slate-200 bg-white">
                  <div className="text-slate-500">Project Name</div>
                  <div className="font-semibold text-slate-900 mt-0.5">{exportResult.projectName}</div>
                </div>

                <div className="p-3.5 rounded-xl border border-slate-200 bg-white">
                  <div className="text-slate-500">ZIP File Name</div>
                  <div className="font-mono font-semibold text-slate-900 mt-0.5 truncate">
                    {exportResult.zipFilename}
                  </div>
                </div>

                <div className="p-3.5 rounded-xl border border-slate-200 bg-white">
                  <div className="text-slate-500">ZIP File Size</div>
                  <div className="font-semibold text-slate-900 mt-0.5 tabular-nums">
                    {formatBytes(exportResult.zipSizeBytes)}{' '}
                    <span className="text-slate-400 font-normal">
                      ({exportResult.zipSizeBytes.toLocaleString()} bytes)
                    </span>
                  </div>
                </div>

                <div className="p-3.5 rounded-xl border border-slate-200 bg-white">
                  <div className="text-slate-500">Total Files Included</div>
                  <div className="font-semibold text-slate-900 mt-0.5 tabular-nums">
                    {exportResult.totalFilesIncluded} safe project files
                  </div>
                </div>

                <div className="p-3.5 rounded-xl border border-slate-200 bg-white">
                  <div className="text-slate-500">Android Project Validation Status</div>
                  <div
                    className={`font-semibold mt-0.5 ${
                      v.androidValidationStatus === 'verified' ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {v.androidValidationStatus === 'verified'
                      ? `Verified (${v.passedChecks}/${v.totalChecks} checks passed)`
                      : `Incomplete (${v.passedChecks}/${v.totalChecks} checks passed)`}
                  </div>
                </div>

                <div className="p-3.5 rounded-xl border border-slate-200 bg-white">
                  <div className="text-slate-500">GitHub Actions Configuration Status</div>
                  <div
                    className={`font-semibold mt-0.5 ${
                      v.githubActionsStatus === 'configured' ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {v.githubActionsStatus === 'configured'
                      ? 'Configured (build-apk.yml & build-aab.yml)'
                      : 'Incomplete'}
                  </div>
                </div>

                <div className="p-3.5 rounded-xl border border-slate-200 bg-white sm:col-span-2">
                  <div className="text-slate-500">Missing Files</div>
                  {v.missingFiles.length === 0 ? (
                    <div className="font-semibold text-emerald-700 mt-0.5">
                      None — all required Android, Capacitor, Gradle wrapper, and CI files are present
                    </div>
                  ) : (
                    <ul className="mt-1 space-y-0.5 font-mono text-red-700">
                      {v.missingFiles.map((mf) => (
                        <li key={mf}>{mf}</li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="p-3.5 rounded-xl border border-slate-200 bg-white sm:col-span-2 space-y-1">
                  <div className="text-slate-500">Build Readiness Status</div>
                  <div className="font-semibold text-slate-900">{v.buildReadinessStatus}</div>
                  <p className="text-slate-500 leading-relaxed">{v.localEnvironmentLimitation}</p>
                </div>
              </div>

              {/* Excluded files transparency */}
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold text-slate-800">Clean Repository Archive:</span>{' '}
                  Automatically excluded {v.excludedCategories.join(', ')}.
                </div>
              </div>

              {/* Expandable 14-point validation checklist */}
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <button
                  type="button"
                  onClick={() => setChecksExpanded((prev) => !prev)}
                  className="w-full px-4 py-3 bg-white hover:bg-slate-50 flex items-center justify-between text-xs font-semibold text-slate-800 cursor-pointer"
                >
                  <span>
                    Validation Checklist ({v.passedChecks}/{v.totalChecks} checks passed)
                  </span>
                  {checksExpanded ? (
                    <ChevronUp className="w-4 h-4 text-slate-500" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-500" />
                  )}
                </button>
                {checksExpanded && (
                  <div className="divide-y divide-slate-100 border-t border-slate-200 bg-slate-50/50">
                    {v.checks.map((c) => (
                      <div key={c.id} className="px-4 py-2.5 flex items-start gap-2.5 text-xs">
                        {c.passed ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                        ) : (
                          <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                        )}
                        <div>
                          <div className="font-semibold text-slate-900">{c.label}</div>
                          <div className="text-slate-600">{c.detail}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            {exportResult && (
              <>
                <button
                  type="button"
                  onClick={() => void handleManualDownloadClick()}
                  disabled={isWorking}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold tracking-wide cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  DOWNLOAD ZIP
                </button>
                <a
                  href={exportResult.downloadUrl}
                  download={exportResult.zipFilename}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 hover:text-emerald-800 underline"
                >
                  Direct Download Link ({exportResult.zipFilename})
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void runExportPipeline()}
              disabled={isWorking}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-50 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isWorking ? 'animate-spin' : ''}`} />
              Rebuild ZIP
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
