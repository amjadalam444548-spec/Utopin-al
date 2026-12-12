import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowUpCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  PackageCheck,
  Play,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { apiRequest, downloadProtectedFile } from '../api';
import {
  AndroidInspectionReport,
  BuildArtifactItem,
  BuildRunItem,
  ProjectSummary,
  ReleaseRecord,
} from '../types';

interface UpdatePanelProps {
  project: ProjectSummary;
  buildRuns: BuildRunItem[];
  onBuildRunsUpdated: (runs: BuildRunItem[]) => void;
  onProjectUpdated: (project: ProjectSummary) => void;
  onJumpToSecuritySettings: () => void;
}

function parseArtifacts(raw: string): BuildArtifactItem[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function UpdatePanel({
  project,
  buildRuns,
  onBuildRunsUpdated,
  onProjectUpdated,
  onJumpToSecuritySettings,
}: UpdatePanelProps) {
  const [report, setReport] = useState<AndroidInspectionReport | null>(null);
  const [releases, setReleases] = useState<ReleaseRecord[]>([]);
  const [signingConfigured, setSigningConfigured] = useState(false);
  const [playConfigured, setPlayConfigured] = useState(false);
  const [playMeta, setPlayMeta] = useState<{ service_account_email: string } | null>(null);

  const [loading, setLoading] = useState(true);
  const [bumping, setBumping] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [triggeringCi, setTriggeringCi] = useState(false);
  const [refreshingCi, setRefreshingCi] = useState(false);
  const [nextVersionName, setNextVersionName] = useState('');

  const [playConfirmed, setPlayConfirmed] = useState(false);
  const [verifyingPlay, setVerifyingPlay] = useState(false);
  const [playVerifyResult, setPlayVerifyResult] = useState<string | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  useEffect(() => {
    void inspectProject();
    if (project.githubConnection) {
      void refreshCiBuilds(true);
    }
  }, [project.id]);

  async function inspectProject() {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{
        report: AndroidInspectionReport;
        signingConfigured: boolean;
        playConfigured: boolean;
        playMeta: { service_account_email: string } | null;
        releases: ReleaseRecord[];
      }>(`/api/projects/${project.id}/release/inspect`);
      setReport(res.report);
      setSigningConfigured(res.signingConfigured);
      setPlayConfigured(res.playConfigured);
      setPlayMeta(res.playMeta);
      setReleases(res.releases);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to inspect Android configuration.');
    } finally {
      setLoading(false);
    }
  }

  async function refreshCiBuilds(silent = false) {
    if (!silent) setError(null);
    setRefreshingCi(true);
    try {
      const res = await apiRequest<{ buildRuns: BuildRunItem[] }>(
        `/api/projects/${project.id}/github/runs`
      );
      onBuildRunsUpdated(res.buildRuns);
    } catch (err) {
      if (!silent) {
        setError(err instanceof Error ? err.message : 'Failed to load GitHub Actions builds.');
      }
    } finally {
      setRefreshingCi(false);
    }
  }

  async function triggerCiBuild() {
    setTriggeringCi(true);
    setError(null);
    setStatusNotice(null);
    try {
      const res = await apiRequest<{ ok: boolean; buildRuns: BuildRunItem[] }>(
        `/api/projects/${project.id}/github/trigger-build`,
        { method: 'POST', body: '{}' }
      );
      onBuildRunsUpdated(res.buildRuns);
      setStatusNotice(
        'GitHub Actions workflow triggered. Refresh status in ~1-2 minutes to download compiled APK & AAB artifacts.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to trigger GitHub Actions build.');
    } finally {
      setTriggeringCi(false);
    }
  }

  async function handleBumpVersion() {
    setBumping(true);
    setError(null);
    setStatusNotice(null);
    try {
      const res = await apiRequest<{
        versionName: string;
        versionCode: number;
        project: ProjectSummary;
      }>(`/api/projects/${project.id}/release/increment-version`, {
        method: 'POST',
        body: JSON.stringify({ nextVersionName: nextVersionName.trim() || undefined }),
      });
      setNextVersionName('');
      onProjectUpdated(res.project);
      setStatusNotice(
        `Incremented release version to ${res.versionName} (versionCode ${res.versionCode}) while preserving ${res.project.packageId}.`
      );
      await inspectProject();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to increment versionCode.');
    } finally {
      setBumping(false);
    }
  }

  async function handlePrepareRelease() {
    setPreparing(true);
    setError(null);
    setStatusNotice(null);
    try {
      const res = await apiRequest<{
        status: string;
        artifactName: string;
        errorLog: string | null;
        report: AndroidInspectionReport;
        project: ProjectSummary;
        releases: ReleaseRecord[];
      }>(`/api/projects/${project.id}/release/prepare`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setReport(res.report);
      setReleases(res.releases);
      onProjectUpdated(res.project);
      if (res.errorLog) {
        setStatusNotice(res.errorLog);
      } else {
        setStatusNotice(`Release package ${res.artifactName} validated and ready.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Release validation failed.');
      await inspectProject();
    } finally {
      setPreparing(false);
    }
  }

  async function handleVerifyPlayApi() {
    if (!playConfirmed) return;
    setVerifyingPlay(true);
    setError(null);
    setPlayVerifyResult(null);
    try {
      const res = await apiRequest<{
        ok: boolean;
        result: { editId: string; packageId: string };
      }>(`/api/projects/${project.id}/release/verify-play`, {
        method: 'POST',
        body: JSON.stringify({ confirmedByUser: true }),
      });
      setPlayVerifyResult(
        `Verified live Google Play Developer API access for ${res.result.packageId} (Edit ID ${res.result.editId}).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google Play API verification failed.');
    } finally {
      setVerifyingPlay(false);
    }
  }

  if (loading || !report) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-500">
        Inspecting Android Gradle, Manifest, and signing configuration...
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {error && (
        <div className="p-3.5 rounded-2xl bg-red-50 border border-red-200 text-sm text-red-700 flex items-start gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {statusNotice && (
        <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-900">
          {statusNotice}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Android Configuration Inspector & Release Builder */}
        <div className="lg:col-span-7 space-y-5">
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Android Release Inspection
                </h3>
                <p className="text-xs text-slate-500">
                  Validates package identity, version monotonicity, permissions, and signing config.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void inspectProject()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Re-Inspect
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                <div className="text-slate-500 mb-0.5">Application Package ID</div>
                <div className="font-mono font-semibold text-slate-900">
                  {report.packageId || 'Missing'}
                </div>
                <div className="text-[11px] text-emerald-700 mt-1">
                  {report.identityPreserved
                    ? 'Original package identity locked & verified'
                    : 'Identity mismatch detected'}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                <div className="text-slate-500 mb-0.5">Version Name &amp; Code</div>
                <div className="font-semibold text-slate-900 tabular-nums">
                  {report.versionName || '?'} · Code {report.versionCode ?? '?'}
                </div>
                <div className="text-[11px] text-slate-600 mt-1">
                  {report.versionCodeMonotonic
                    ? 'Monotonic increment check passed'
                    : 'Must increment versionCode above prior release'}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                <div className="text-slate-500 mb-0.5">SDK &amp; R8 Release Config</div>
                <div className="font-semibold text-slate-900 tabular-nums">
                  minSdk {report.minSdk ?? '?'} · targetSdk {report.targetSdk ?? '?'}
                </div>
                <div className="text-[11px] text-slate-600 mt-1">
                  Minify: {report.minifyEnabled ? 'Enabled' : 'Disabled'} · Shrink:{' '}
                  {report.shrinkResources ? 'Enabled' : 'Disabled'}
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                <div className="text-slate-500 mb-0.5">Signing Identity</div>
                <div className="font-semibold text-slate-900">
                  {signingConfigured
                    ? `Alias: ${report.signingKeyAlias || 'Configured'}`
                    : 'Not Configured'}
                </div>
                <button
                  type="button"
                  onClick={onJumpToSecuritySettings}
                  className="text-[11px] font-medium text-emerald-700 hover:underline mt-1 cursor-pointer"
                >
                  {signingConfigured ? 'Manage Upload Key' : 'Configure Signing Keystore'}
                </button>
              </div>
            </div>

            <div>
              <div className="text-xs font-semibold text-slate-700 mb-1.5">
                Declared Manifest Permissions ({report.permissions.length})
              </div>
              {report.permissions.length === 0 ? (
                <p className="text-xs text-slate-500">No uses-permission tags declared.</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {report.permissions.map((perm) => (
                    <span
                      key={perm}
                      className="text-xs font-mono text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1"
                    >
                      {perm}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {report.errors.length > 0 && (
              <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 space-y-1">
                <div className="text-xs font-semibold text-red-800">Blocking Release Errors</div>
                {report.errors.map((err) => (
                  <div key={err} className="text-xs text-red-700">
                    • {err}
                  </div>
                ))}
              </div>
            )}

            {report.warnings.length > 0 && (
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 space-y-1">
                <div className="text-xs font-semibold text-amber-900">Release Warnings</div>
                {report.warnings.map((w) => (
                  <div key={w} className="text-xs text-amber-800">
                    • {w}
                  </div>
                ))}
              </div>
            )}

            <div className="pt-3 border-t border-slate-100 space-y-3">
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={nextVersionName}
                  onChange={(e) => setNextVersionName(e.target.value)}
                  placeholder={`Optional next versionName (current ${project.versionName})`}
                  className="flex-1 px-3.5 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
                <button
                  type="button"
                  disabled={bumping}
                  onClick={() => void handleBumpVersion()}
                  className="px-4 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-800 inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <ArrowUpCircle className="w-3.5 h-3.5 text-emerald-600" />
                  {bumping ? 'Updating...' : `Bump versionCode (+1)`}
                </button>
              </div>

              <button
                type="button"
                disabled={preparing || report.errors.length > 0}
                onClick={() => void handlePrepareRelease()}
                className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <PackageCheck className="w-4 h-4" />
                {preparing
                  ? 'Validating & Packaging Release...'
                  : 'Validate & Prepare Clean Release Source ZIP'}
              </button>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-2.5">
            <h3 className="text-sm font-semibold text-slate-900">
              Android Build Environment Status
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
              {[
                { label: 'JDK (java)', ok: report.environment.javaAvailable },
                { label: 'Gradle', ok: report.environment.gradleAvailable },
                { label: 'Keytool', ok: report.environment.keytoolAvailable },
                { label: 'Android SDK', ok: report.environment.androidSdkConfigured },
              ].map((item) => (
                <div
                  key={item.label}
                  className="p-2.5 rounded-xl bg-slate-50 border border-slate-100 flex items-center justify-between"
                >
                  <span className="text-slate-700">{item.label}</span>
                  <span
                    className={
                      item.ok ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'
                    }
                  >
                    {item.ok ? 'Ready' : 'Absent'}
                  </span>
                </div>
              ))}
            </div>
            {!report.environment.canCompileAabLocally && (
              <p className="text-xs text-slate-500 leading-relaxed">
                This server container does not include the Android SDK/Gradle binary toolchain, so compiled <code className="font-mono">.apk</code> and <code className="font-mono">.aab</code> binaries are built in GitHub Actions (panel on the right) or locally from the Clean Release Source ZIP.
              </p>
            )}
          </div>
        </div>

        {/* Right: Cloud APK/AAB Builds, Optional Play API & Release History */}
        <div className="lg:col-span-5 space-y-5">
          {/* Cloud APK & AAB Artifacts via GitHub Actions */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">
                Compiled APK &amp; AAB Builds (GitHub Actions)
              </h3>
              {project.githubConnection && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={refreshingCi}
                    onClick={() => void refreshCiBuilds(false)}
                    className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 cursor-pointer"
                    title="Refresh CI status"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${refreshingCi ? 'animate-spin' : ''}`} />
                  </button>
                  <button
                    type="button"
                    disabled={triggeringCi}
                    onClick={() => void triggerCiBuild()}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                  >
                    <Play className="w-3 h-3" />
                    {triggeringCi ? 'Building...' : 'Build APK & AAB'}
                  </button>
                </div>
              )}
            </div>

            {!project.githubConnection ? (
              <p className="text-xs text-slate-500">
                Push this app in the <strong>PUSH</strong> tab to compile real <code className="font-mono">.apk</code> and <code className="font-mono">.aab</code> installers via GitHub Actions.
              </p>
            ) : buildRuns.length === 0 ? (
              <p className="text-xs text-slate-500">
                No GitHub Actions runs loaded yet. Click <strong>Build APK &amp; AAB</strong> or refresh after pushing.
              </p>
            ) : (
              <div className="space-y-2.5 max-h-64 overflow-y-auto">
                {buildRuns.slice(0, 5).map((run) => {
                  const artifacts = parseArtifacts(run.artifacts_json);
                  const passed = run.status === 'completed' && run.conclusion === 'success';
                  const failed =
                    run.status === 'completed' && run.conclusion && run.conclusion !== 'success';
                  return (
                    <div
                      key={run.id}
                      className="p-3 rounded-xl border border-slate-200 bg-slate-50 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-slate-900 flex items-center gap-1.5">
                          {passed ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                          ) : failed ? (
                            <XCircle className="w-3.5 h-3.5 text-red-600" />
                          ) : (
                            <RefreshCw className="w-3.5 h-3.5 text-amber-600 animate-spin" />
                          )}
                          Run #{run.github_run_id} ·{' '}
                          {run.status === 'completed' ? run.conclusion || 'done' : run.status}
                        </span>
                        <a
                          href={run.html_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 hover:underline"
                        >
                          Logs
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                      {artifacts.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {artifacts.map((art) => (
                            <button
                              key={art.id}
                              type="button"
                              disabled={art.expired}
                              onClick={() =>
                                void downloadProtectedFile(
                                  `/api/projects/${project.id}/github/artifacts/${art.id}/download`,
                                  `${project.packageId}-${art.name}.zip`
                                )
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:bg-emerald-50 text-[11px] font-semibold text-slate-800 cursor-pointer"
                            >
                              <Download className="w-3 h-3 text-emerald-600" />
                              {art.name}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              <h3 className="text-sm font-semibold text-slate-900">
                Optional: Google Play Console API
              </h3>
            </div>
            {playConfigured && playMeta ? (
              <div className="space-y-3">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 text-xs">
                  <div className="text-slate-500">Configured Service Account</div>
                  <div className="font-mono text-slate-900 truncate mt-0.5">
                    {playMeta.service_account_email}
                  </div>
                </div>
                <label className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={playConfirmed}
                    onChange={(e) => setPlayConfirmed(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                  />
                  <span>
                    I confirm verifying package <code className="font-mono">{project.packageId}</code> directly against Google Play Console API.
                  </span>
                </label>
                <button
                  type="button"
                  disabled={!playConfirmed || verifyingPlay}
                  onClick={() => void handleVerifyPlayApi()}
                  className="w-full py-2 px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                >
                  {verifyingPlay ? 'Contacting Play Console API...' : 'Verify Play Store Connection'}
                </button>
                {playVerifyResult && (
                  <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{playVerifyResult}</span>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-2.5 text-xs text-slate-600">
                <p>
                  Not required for personal Android phone installation. Only configure a Google Play Service Account in Security Settings if you later decide to distribute via Play Console.
                </p>
                <button
                  type="button"
                  onClick={onJumpToSecuritySettings}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 font-semibold text-slate-800 cursor-pointer"
                >
                  Configure Service Account
                </button>
              </div>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">
              Release History ({releases.length})
            </h3>
            {releases.length === 0 ? (
              <p className="text-xs text-slate-500 py-4">
                No release packages prepared yet for {project.name}.
              </p>
            ) : (
              <div className="space-y-2.5 max-h-96 overflow-y-auto">
                {releases.map((rel) => (
                  <div
                    key={rel.id}
                    className="p-3 rounded-xl border border-slate-200 bg-slate-50 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-semibold text-slate-900 tabular-nums">
                          v{rel.version_name} (Code {rel.version_code})
                        </div>
                        <div className="text-[11px] font-mono text-slate-500">
                          {rel.package_id}
                        </div>
                      </div>
                      <span
                        className={`text-[11px] font-semibold ${
                          rel.status === 'failed'
                            ? 'text-red-600'
                            : rel.status === 'env_missing'
                            ? 'text-amber-700'
                            : 'text-emerald-700'
                        }`}
                      >
                        {rel.status === 'env_missing'
                          ? 'Source Bundle Ready'
                          : rel.status === 'failed'
                          ? 'Validation Error'
                          : 'Validated'}
                      </span>
                    </div>
                    {rel.error_log && (
                      <p className="text-[11px] text-slate-600 leading-relaxed">{rel.error_log}</p>
                    )}
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-[11px] text-slate-400 tabular-nums">
                        {new Date(rel.created_at).toLocaleString()}
                      </span>
                      {rel.artifact_name && (
                        <button
                          type="button"
                          onClick={() =>
                            void downloadProtectedFile(
                              `/api/projects/${project.id}/release/download/${rel.id}`,
                              rel.artifact_name!
                            )
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-xs font-medium text-slate-800 cursor-pointer"
                        >
                          <Download className="w-3 h-3" />
                          Download Bundle
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
