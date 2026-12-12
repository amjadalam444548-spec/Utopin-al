import { FormEvent, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Download,
  ExternalLink,
  File,
  Folder,
  GitBranch,
  GitCommit,
  Github,
  KeyRound,
  Lock,
  Play,
  RefreshCw,
  ShieldCheck,
  UploadCloud,
  Wrench,
  XCircle,
} from 'lucide-react';
import { apiRequest, downloadProtectedFile } from '../api';
import {
  AndroidInspectionReport,
  BuildArtifactItem,
  BuildRunItem,
  GitHubAccountInfo,
  GitHubDiffResponse,
  GitHubRepoItem,
  ProjectFile,
  ProjectSummary,
  SyncHistoryItem,
} from '../types';

interface PushPanelProps {
  project: ProjectSummary;
  syncHistory: SyncHistoryItem[];
  buildRuns: BuildRunItem[];
  onFilesUpdated: (files: ProjectFile[]) => void;
  onBuildRunsUpdated: (runs: BuildRunItem[]) => void;
  onProjectUpdated: (project: ProjectSummary, syncHistory: SyncHistoryItem[]) => void;
}

interface RepoBranch {
  name: string;
  commit: { sha: string };
}

interface RepoContent {
  name: string;
  path: string;
  type: 'file' | 'dir' | 'symlink' | 'submodule';
  size: number;
}

interface RepoCommit {
  sha: string;
  html_url: string;
  commit: { message: string; author: { name: string; date: string } };
}

function parseArtifacts(raw: string): BuildArtifactItem[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function PushPanel({
  project,
  syncHistory,
  buildRuns,
  onFilesUpdated,
  onBuildRunsUpdated,
  onProjectUpdated,
}: PushPanelProps) {
  const [ghAccount, setGhAccount] = useState<GitHubAccountInfo | null>(null);
  const [loadingAccount, setLoadingAccount] = useState(true);
  const [patInput, setPatInput] = useState('');
  const [connectingPat, setConnectingPat] = useState(false);

  const [validation, setValidation] = useState<AndroidInspectionReport | null>(null);
  const [repairing, setRepairing] = useState(false);
  const [repairNotice, setRepairNotice] = useState<string | null>(null);

  const [repos, setRepos] = useState<GitHubRepoItem[]>([]);
  const [selectedRepoId, setSelectedRepoId] = useState<number | ''>('');
  const [branches, setBranches] = useState<RepoBranch[]>([]);
  const [selectedBranch, setSelectedBranch] = useState('main');

  const [repoSubPath, setRepoSubPath] = useState('');
  const [repoContents, setRepoContents] = useState<RepoContent[]>([]);
  const [repoCommits, setRepoCommits] = useState<RepoCommit[]>([]);
  const [loadingRepoMeta, setLoadingRepoMeta] = useState(false);

  const [diffData, setDiffData] = useState<GitHubDiffResponse | null>(null);
  const [approvedUpserts, setApprovedUpserts] = useState<Set<string>>(new Set());
  const [approvedDeletes, setApprovedDeletes] = useState<Set<string>>(new Set());
  const [expandedDiffPath, setExpandedDiffPath] = useState<string | null>(null);

  const [commitMessage, setCommitMessage] = useState('');
  const [confirmPushModal, setConfirmPushModal] = useState(false);
  const [pushing, setPushing] = useState(false);
  const [triggeringBuild, setTriggeringBuild] = useState(false);
  const [refreshingRuns, setRefreshingRuns] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pushSuccess, setPushSuccess] = useState<{ sha: string; url: string } | null>(null);

  const boundRepo = project.githubConnection;

  useEffect(() => {
    void loadValidation();
    void loadGitHubState();
    void loadDiff();
  }, [project.id]);

  async function loadValidation() {
    try {
      const res = await apiRequest<{ report: AndroidInspectionReport }>(
        `/api/projects/${project.id}/validate`
      );
      setValidation(res.report);
    } catch {
      // ignore transient error
    }
  }

  async function handleRepairStructure() {
    setRepairing(true);
    setError(null);
    setRepairNotice(null);
    try {
      const res = await apiRequest<{
        ok: boolean;
        repairedPaths: string[];
        files: ProjectFile[];
        report: AndroidInspectionReport;
      }>(`/api/projects/${project.id}/repair-structure`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setValidation(res.report);
      onFilesUpdated(res.files);
      await loadDiff();
      if (res.repairedPaths.length > 0) {
        setRepairNotice(
          `Added ${res.repairedPaths.length} missing Android build/CI file(s) safely without overwriting your existing code.`
        );
      } else {
        setRepairNotice('All required Android project and CI files are already present.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Auto-repair failed.');
    } finally {
      setRepairing(false);
    }
  }

  async function loadGitHubState() {
    setLoadingAccount(true);
    setError(null);
    try {
      const acc = await apiRequest<{ connected: boolean; account: GitHubAccountInfo | null }>(
        '/api/github/account'
      );
      setGhAccount(acc.account);
      if (acc.connected) {
        if (boundRepo) {
          void inspectConnectedRepo(boundRepo.repoOwner, boundRepo.repoName, boundRepo.branch, '');
          void refreshCiRuns(true);
        } else {
          const repoRes = await apiRequest<{ repos: GitHubRepoItem[] }>('/api/github/repos');
          setRepos(repoRes.repos);
          if (repoRes.repos.length > 0) {
            const first = repoRes.repos[0];
            setSelectedRepoId(first.id);
            setSelectedBranch(first.defaultBranch || 'main');
            void loadRepoBranchesAndTree(first.owner, first.name, first.defaultBranch || 'main');
          }
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load GitHub status.');
    } finally {
      setLoadingAccount(false);
    }
  }

  async function loadDiff() {
    try {
      const diff = await apiRequest<GitHubDiffResponse>(`/api/projects/${project.id}/github/diff`);
      setDiffData(diff);
      const upserts = new Set<string>();
      for (const a of diff.added) upserts.add(a.path);
      for (const m of diff.modified) upserts.add(m.path);
      setApprovedUpserts(upserts);
      setApprovedDeletes(new Set());
      setCommitMessage(
        diff.isFirstPush
          ? `Initial push of ${project.name} (${project.versionName})`
          : `Update ${project.name}: ${diff.added.length} added, ${diff.modified.length} modified`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to compute file diff.');
    }
  }

  async function loadRepoBranchesAndTree(owner: string, repo: string, branchName: string) {
    setLoadingRepoMeta(true);
    try {
      const brRes = await apiRequest<{ branches: RepoBranch[] }>(
        `/api/github/branches?owner=${encodeURIComponent(owner)}&repo=${encodeURIComponent(repo)}`
      );
      setBranches(brRes.branches);
      const effectiveBranch =
        brRes.branches.find((b) => b.name === branchName)?.name ||
        brRes.branches[0]?.name ||
        branchName;
      setSelectedBranch(effectiveBranch);
      await inspectConnectedRepo(owner, repo, effectiveBranch, '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to inspect repository.');
    } finally {
      setLoadingRepoMeta(false);
    }
  }

  async function inspectConnectedRepo(
    owner: string,
    repo: string,
    branch: string,
    subPath: string
  ) {
    setLoadingRepoMeta(true);
    try {
      const [contentsRes, commitsRes] = await Promise.all([
        apiRequest<{ items: RepoContent[] }>(
          `/api/github/contents?owner=${encodeURIComponent(owner)}&repo=${encodeURIComponent(
            repo
          )}&branch=${encodeURIComponent(branch)}&path=${encodeURIComponent(subPath)}`
        ),
        apiRequest<{ commits: RepoCommit[] }>(
          `/api/github/commits?owner=${encodeURIComponent(owner)}&repo=${encodeURIComponent(
            repo
          )}&branch=${encodeURIComponent(branch)}`
        ),
      ]);
      setRepoSubPath(subPath);
      setRepoContents(contentsRes.items);
      setRepoCommits(commitsRes.commits);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to read repository contents.');
    } finally {
      setLoadingRepoMeta(false);
    }
  }

  async function handleConnectPat(e: FormEvent) {
    e.preventDefault();
    if (!patInput.trim()) return;
    setConnectingPat(true);
    setError(null);
    try {
      await apiRequest('/api/github/account', {
        method: 'POST',
        body: JSON.stringify({ token: patInput.trim() }),
      });
      setPatInput('');
      await loadGitHubState();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid GitHub token.');
    } finally {
      setConnectingPat(false);
    }
  }

  async function executePush() {
    setConfirmPushModal(false);
    setPushing(true);
    setError(null);
    setPushSuccess(null);

    const chosenRepo = boundRepo
      ? { id: boundRepo.repoId, owner: boundRepo.repoOwner, name: boundRepo.repoName }
      : repos.find((r) => r.id === selectedRepoId);

    const targetBranch = boundRepo ? boundRepo.branch : selectedBranch;

    if (!chosenRepo) {
      setError('Select a repository before pushing.');
      setPushing(false);
      return;
    }

    try {
      const res = await apiRequest<{
        ok: boolean;
        commitSha: string;
        commitUrl: string;
        project: ProjectSummary;
        syncHistory: SyncHistoryItem[];
      }>(`/api/projects/${project.id}/github/push`, {
        method: 'POST',
        body: JSON.stringify({
          repoId: chosenRepo.id,
          repoOwner: chosenRepo.owner,
          repoName: chosenRepo.name,
          branch: targetBranch,
          commitMessage: commitMessage.trim(),
          approvedUpsertPaths: Array.from(approvedUpserts),
          approvedDeletePaths: Array.from(approvedDeletes),
        }),
      });
      setPushSuccess({ sha: res.commitSha, url: res.commitUrl });
      onProjectUpdated(res.project, res.syncHistory);
      await loadDiff();
      await inspectConnectedRepo(chosenRepo.owner, chosenRepo.name, targetBranch, '');
      await refreshCiRuns(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'GitHub push failed. Your local project is safe.');
    } finally {
      setPushing(false);
    }
  }

  async function refreshCiRuns(silent = false) {
    if (!silent) setError(null);
    setRefreshingRuns(true);
    try {
      const res = await apiRequest<{ buildRuns: BuildRunItem[] }>(
        `/api/projects/${project.id}/github/runs`
      );
      onBuildRunsUpdated(res.buildRuns);
    } catch (err) {
      if (!silent) {
        setError(err instanceof Error ? err.message : 'Failed to load GitHub Actions status.');
      }
    } finally {
      setRefreshingRuns(false);
    }
  }

  async function handleTriggerBuild() {
    setTriggeringBuild(true);
    setError(null);
    try {
      const res = await apiRequest<{ ok: boolean; buildRuns: BuildRunItem[] }>(
        `/api/projects/${project.id}/github/trigger-build`,
        { method: 'POST', body: '{}' }
      );
      onBuildRunsUpdated(res.buildRuns);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to dispatch Android CI build on GitHub Actions.'
      );
    } finally {
      setTriggeringBuild(false);
    }
  }

  function toggleUpsert(path: string) {
    setApprovedUpserts((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }

  function toggleDelete(path: string) {
    setApprovedDeletes((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }

  const activeOwner = boundRepo
    ? boundRepo.repoOwner
    : repos.find((r) => r.id === selectedRepoId)?.owner || '';
  const activeRepoName = boundRepo
    ? boundRepo.repoName
    : repos.find((r) => r.id === selectedRepoId)?.name || '';
  const activeBranch = boundRepo ? boundRepo.branch : selectedBranch;

  const totalSelected = approvedUpserts.size + approvedDeletes.size;

  return (
    <div className="space-y-5">
      {error && (
        <div className="p-3.5 rounded-2xl bg-red-50 border border-red-200 text-sm text-red-700">
          {error}
        </div>
      )}

      {repairNotice && (
        <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-900">
          {repairNotice}
        </div>
      )}

      {pushSuccess && (
        <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-sm text-emerald-900">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
            <span>
              Files pushed to GitHub (<code className="font-mono">{pushSuccess.sha.slice(0, 7)}</code>). Trigger or refresh GitHub Actions below to verify APK &amp; AAB compilation.
            </span>
          </div>
          <a
            href={pushSuccess.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 hover:underline"
          >
            View Commit on GitHub
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      )}

      {/* Pre-Push Android Validation & Clean ZIP Bar */}
      {validation && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <ShieldCheck
                className={`w-5 h-5 shrink-0 ${
                  validation.isBuildReady ? 'text-emerald-600' : 'text-amber-600'
                }`}
              />
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Pre-Push Android Project Validation ({validation.passedChecks}/{validation.totalChecks})
                </h3>
                <p className="text-xs text-slate-500">
                  {validation.isBuildReady
                    ? 'Gradle wrapper, AndroidManifest.xml, resources, and GitHub Actions APK/AAB workflow verified.'
                    : 'Some required Android build or CI scaffolding files are missing. Auto-Repair adds only missing files safely.'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!validation.isBuildReady && (
                <button
                  type="button"
                  disabled={repairing}
                  onClick={() => void handleRepairStructure()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
                >
                  <Wrench className="w-3.5 h-3.5" />
                  {repairing ? 'Repairing...' : 'Auto-Repair Missing Files'}
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  void downloadProtectedFile(
                    `/api/projects/${project.id}/export-zip`,
                    `${project.packageId}-project.zip`
                  )
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Export Clean ZIP
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {validation.validationChecks.map((chk) => (
              <div
                key={chk.id}
                className={`p-3 rounded-xl border text-xs ${
                  chk.passed
                    ? 'bg-slate-50 border-slate-200'
                    : 'bg-amber-50/70 border-amber-200'
                }`}
              >
                <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                  {chk.passed ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  )}
                  <span className="truncate">{chk.label}</span>
                </div>
                <p className="text-[11px] text-slate-600 mt-1 leading-snug">{chk.detail}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {loadingAccount ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-500">
          Checking GitHub connection...
        </div>
      ) : !ghAccount ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 max-w-xl mx-auto">
          <div className="flex items-center gap-3 mb-4">
            <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center">
              <Github className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-slate-900">Connect GitHub When Ready to Push</h3>
              <p className="text-xs text-slate-500">
                GitHub authentication is separate from app startup. Tokens are encrypted on the backend and never saved in browser storage.
              </p>
            </div>
          </div>
          <form onSubmit={handleConnectPat} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                GitHub Personal Access Token (repo + workflow scope)
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  required
                  value={patInput}
                  onChange={(e) => setPatInput(e.target.value)}
                  placeholder="ghp_... or github_pat_..."
                  className="w-full pl-10 pr-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={connectingPat}
              className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-semibold cursor-pointer"
            >
              {connectingPat ? 'Verifying with GitHub...' : 'Verify & Connect GitHub'}
            </button>
          </form>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Target Repo, Diff Approval & CI Build Verification */}
          <div className="lg:col-span-7 space-y-5">
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Github className="w-5 h-5 text-slate-900" />
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900">
                      Connected as @{ghAccount.github_username}
                    </h3>
                    <p className="text-xs text-slate-500">
                      {boundRepo
                        ? 'Project is bound to a single repository and branch to prevent duplicate repos.'
                        : 'Select target repository and branch for the initial synchronization.'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void loadDiff()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Refresh Diff
                </button>
              </div>

              {boundRepo ? (
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                      <Lock className="w-3.5 h-3.5 text-emerald-600" />
                      <span>
                        {boundRepo.repoOwner}/{boundRepo.repoName}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 flex items-center gap-2">
                      <span className="inline-flex items-center gap-1 font-mono">
                        <GitBranch className="w-3 h-3" />
                        {boundRepo.branch}
                      </span>
                      {boundRepo.lastCommitSha && (
                        <>
                          <span>·</span>
                          <span className="font-mono">
                            HEAD {boundRepo.lastCommitSha.slice(0, 7)}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                  <span className="text-xs font-medium text-emerald-700">Locked Connection</span>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Repository
                    </label>
                    <select
                      value={selectedRepoId}
                      onChange={(e) => {
                        const id = Number(e.target.value);
                        setSelectedRepoId(id);
                        const r = repos.find((item) => item.id === id);
                        if (r) {
                          void loadRepoBranchesAndTree(r.owner, r.name, r.defaultBranch || 'main');
                        }
                      }}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl bg-white"
                    >
                      {repos.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.fullName} {r.private ? '(Private)' : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Branch
                    </label>
                    <select
                      value={selectedBranch}
                      onChange={(e) => {
                        const br = e.target.value;
                        setSelectedBranch(br);
                        if (activeOwner && activeRepoName) {
                          void inspectConnectedRepo(activeOwner, activeRepoName, br, '');
                        }
                      }}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl bg-white"
                    >
                      {branches.length > 0 ? (
                        branches.map((b) => (
                          <option key={b.name} value={b.name}>
                            {b.name}
                          </option>
                        ))
                      ) : (
                        <option value={selectedBranch}>{selectedBranch}</option>
                      )}
                    </select>
                  </div>
                </div>
              )}
            </div>

            {/* Incremental Change Summary & Diff Approval */}
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Incremental File Synchronization
                  </h3>
                  <p className="text-xs text-slate-500">
                    Private keystores, .env files, and local build caches are automatically excluded.
                  </p>
                </div>
                {diffData && (
                  <div className="flex items-center gap-3 text-xs tabular-nums">
                    <span className="text-emerald-700 font-semibold">
                      +{diffData.added.length} New
                    </span>
                    <span className="text-slate-700 font-semibold">
                      ~{diffData.modified.length} Modified
                    </span>
                    <span className="text-red-600 font-semibold">
                      -{diffData.deleted.length} Deleted
                    </span>
                  </div>
                )}
              </div>

              {!diffData || diffData.totalChanges === 0 ? (
                <div className="py-8 text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-xl">
                  Local workspace matches the latest pushed commit. No pending file changes.
                </div>
              ) : (
                <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                  {[
                    ...diffData.added.map((f) => ({ ...f, kind: 'added' as const })),
                    ...diffData.modified.map((f) => ({ ...f, kind: 'modified' as const })),
                    ...diffData.deleted.map((f) => ({ ...f, kind: 'deleted' as const })),
                  ].map((item) => {
                    const isDelete = item.kind === 'deleted';
                    const checked = isDelete
                      ? approvedDeletes.has(item.path)
                      : approvedUpserts.has(item.path);
                    const expanded = expandedDiffPath === item.path;

                    return (
                      <div
                        key={`${item.kind}-${item.path}`}
                        className="border border-slate-200 rounded-xl overflow-hidden"
                      >
                        <div className="px-3 py-2 bg-slate-50 flex items-center justify-between gap-2">
                          <label className="flex items-center gap-2.5 min-w-0 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                isDelete ? toggleDelete(item.path) : toggleUpsert(item.path)
                              }
                              className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                            />
                            <span
                              className={`text-[11px] font-semibold shrink-0 ${
                                item.kind === 'added'
                                  ? 'text-emerald-700'
                                  : item.kind === 'modified'
                                  ? 'text-amber-700'
                                  : 'text-red-600'
                              }`}
                            >
                              {item.kind === 'added'
                                ? 'NEW'
                                : item.kind === 'modified'
                                ? 'MODIFIED'
                                : 'DELETE (Requires Approval)'}
                            </span>
                            <span className="font-mono text-xs text-slate-800 truncate">
                              {item.path}
                            </span>
                          </label>
                          <button
                            type="button"
                            onClick={() => setExpandedDiffPath(expanded ? null : item.path)}
                            className="text-xs text-slate-600 hover:text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            {expanded ? 'Hide Diff' : 'View Diff'}
                          </button>
                        </div>
                        {expanded && (
                          <pre className="p-3 bg-slate-950 text-slate-100 text-[11px] font-mono overflow-x-auto max-h-56">
                            {item.patch}
                          </pre>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="pt-2 space-y-3 border-t border-slate-100">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Commit Message
                  </label>
                  <input
                    type="text"
                    value={commitMessage}
                    onChange={(e) => setCommitMessage(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <button
                  type="button"
                  disabled={pushing || totalSelected === 0 || !activeRepoName}
                  onClick={() => setConfirmPushModal(true)}
                  className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <UploadCloud className="w-4 h-4" />
                  {pushing
                    ? 'Pushing Commit to GitHub...'
                    : `Review & Push ${totalSelected} Approved File${totalSelected === 1 ? '' : 's'}`}
                </button>
              </div>
            </div>

            {/* GitHub Actions Android Build Verification (APK & AAB) */}
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    GitHub Actions Android Build Verification (APK &amp; AAB)
                  </h3>
                  <p className="text-xs text-slate-500">
                    Runs Gradle compile, unit checks, and builds downloadable APK &amp; AAB artifacts on GitHub Actions.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={!boundRepo || refreshingRuns}
                    onClick={() => void refreshCiRuns(false)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 disabled:opacity-50 text-xs font-medium text-slate-700 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${refreshingRuns ? 'animate-spin' : ''}`} />
                    Refresh Status
                  </button>
                  <button
                    type="button"
                    disabled={!boundRepo || triggeringBuild}
                    onClick={() => void handleTriggerBuild()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    {triggeringBuild ? 'Dispatching...' : 'Trigger APK & AAB Build'}
                  </button>
                </div>
              </div>

              {!boundRepo ? (
                <p className="text-xs text-slate-500 py-4 text-center border border-dashed border-slate-200 rounded-xl">
                  Push this project to GitHub first to run automated APK and AAB verification.
                </p>
              ) : buildRuns.length === 0 ? (
                <p className="text-xs text-slate-500 py-4 text-center border border-dashed border-slate-200 rounded-xl">
                  No GitHub Actions build runs recorded yet. Click Trigger APK &amp; AAB Build or Refresh Status after pushing.
                </p>
              ) : (
                <div className="space-y-2.5 max-h-80 overflow-y-auto">
                  {buildRuns.map((run) => {
                    const artifacts = parseArtifacts(run.artifacts_json);
                    const succeeded = run.status === 'completed' && run.conclusion === 'success';
                    const failed =
                      run.status === 'completed' && run.conclusion && run.conclusion !== 'success';
                    return (
                      <div
                        key={run.id}
                        className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                            {succeeded ? (
                              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                            ) : failed ? (
                              <XCircle className="w-4 h-4 text-red-600 shrink-0" />
                            ) : (
                              <RefreshCw className="w-4 h-4 text-amber-600 animate-spin shrink-0" />
                            )}
                            <span>
                              Run #{run.github_run_id} ·{' '}
                              {run.status === 'completed'
                                ? run.conclusion === 'success'
                                  ? 'Build Passed (APK & AAB Ready)'
                                  : `Build ${run.conclusion || 'Failed'}`
                                : `Running (${run.status})`}
                            </span>
                          </div>
                          <a
                            href={run.html_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:underline"
                          >
                            Logs
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </div>

                        <div className="text-[11px] text-slate-500 font-mono">
                          {run.commit_sha ? `Commit ${run.commit_sha.slice(0, 7)}` : run.branch} ·{' '}
                          {new Date(run.updated_at).toLocaleString()}
                        </div>

                        {artifacts.length > 0 && (
                          <div className="flex flex-wrap gap-2 pt-1">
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
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-emerald-50 hover:border-emerald-300 disabled:opacity-50 text-xs font-semibold text-slate-800 cursor-pointer"
                              >
                                <Download className="w-3.5 h-3.5 text-emerald-600" />
                                {art.name} ({Math.max(1, Math.round(art.size_in_bytes / 1024))} KB)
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
          </div>

          {/* Right: Live GitHub Repo Files & Commit History */}
          <div className="lg:col-span-5 space-y-5">
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900">
                  Repository Files ({activeOwner}/{activeRepoName || '...'})
                </h3>
                {repoSubPath && (
                  <button
                    type="button"
                    onClick={() => {
                      const parent = repoSubPath.split('/').slice(0, -1).join('/');
                      if (activeOwner && activeRepoName) {
                        void inspectConnectedRepo(activeOwner, activeRepoName, activeBranch, parent);
                      }
                    }}
                    className="text-xs font-medium text-emerald-700 hover:underline cursor-pointer"
                  >
                    Up One Folder
                  </button>
                )}
              </div>
              {loadingRepoMeta ? (
                <p className="text-xs text-slate-500 py-4">Loading GitHub repository tree...</p>
              ) : repoContents.length === 0 ? (
                <p className="text-xs text-slate-500 py-4">
                  Repository branch is currently empty or uninitialized.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 max-h-56 overflow-y-auto border border-slate-100 rounded-xl">
                  {repoContents.map((item) => (
                    <button
                      key={item.path}
                      type="button"
                      disabled={item.type !== 'dir'}
                      onClick={() => {
                        if (item.type === 'dir' && activeOwner && activeRepoName) {
                          void inspectConnectedRepo(
                            activeOwner,
                            activeRepoName,
                            activeBranch,
                            item.path
                          );
                        }
                      }}
                      className="w-full px-3 py-2 flex items-center justify-between text-xs text-left hover:bg-slate-50 disabled:hover:bg-white"
                    >
                      <span className="flex items-center gap-2 truncate text-slate-800">
                        {item.type === 'dir' ? (
                          <Folder className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        ) : (
                          <File className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        )}
                        <span className="font-mono truncate">{item.name}</span>
                      </span>
                      {item.type === 'dir' ? (
                        <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                      ) : (
                        <span className="text-[11px] text-slate-400 tabular-nums">
                          {item.size} B
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
              <h3 className="text-sm font-semibold text-slate-900">GitHub Commit History</h3>
              {repoCommits.length === 0 ? (
                <p className="text-xs text-slate-500">No commits on this branch yet.</p>
              ) : (
                <div className="space-y-2 max-h-56 overflow-y-auto">
                  {repoCommits.map((c) => (
                    <a
                      key={c.sha}
                      href={c.html_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block p-2.5 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-100 transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-medium text-slate-900 truncate">
                          {c.commit.message.split('\n')[0]}
                        </span>
                        <span className="text-[11px] font-mono text-emerald-700 shrink-0">
                          {c.sha.slice(0, 7)}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
                        {c.commit.author.name} ·{' '}
                        {new Date(c.commit.author.date).toLocaleDateString()}
                      </div>
                    </a>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
              <h3 className="text-sm font-semibold text-slate-900">
                Utopian Sync Log ({syncHistory.length})
              </h3>
              {syncHistory.length === 0 ? (
                <p className="text-xs text-slate-500">No pushes recorded for this project yet.</p>
              ) : (
                <div className="space-y-2 max-h-48 overflow-y-auto">
                  {syncHistory.map((h) => (
                    <div
                      key={h.id}
                      className="p-2.5 rounded-xl border border-slate-100 bg-slate-50 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-slate-900 truncate flex items-center gap-1.5">
                          <GitCommit className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          {h.commit_message}
                        </span>
                        <span
                          className={`font-semibold shrink-0 ${
                            h.status === 'success' ? 'text-emerald-700' : 'text-red-600'
                          }`}
                        >
                          {h.status === 'success' ? 'Pushed' : 'Failed'}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-1 tabular-nums">
                        +{h.files_added} / ~{h.files_modified} / -{h.files_deleted} ·{' '}
                        {new Date(h.created_at).toLocaleString()}
                      </div>
                      {h.error_message && (
                        <div className="text-[11px] text-red-600 mt-1">{h.error_message}</div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal */}
      {confirmPushModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <h4 className="text-base font-semibold text-slate-900">Confirm GitHub Commit</h4>
            <div className="text-xs text-slate-600 space-y-1.5">
              <p>
                Target:{' '}
                <strong className="text-slate-900">
                  {activeOwner}/{activeRepoName} ({activeBranch})
                </strong>
              </p>
              <p>
                Files to commit:{' '}
                <strong className="text-emerald-700">{approvedUpserts.size} added/modified</strong>
                {approvedDeletes.size > 0 && (
                  <>
                    , <strong className="text-red-600">{approvedDeletes.size} deleted</strong>
                  </>
                )}
              </p>
              <p className="text-slate-500">
                Existing unrelated files in the GitHub repository will be preserved.
              </p>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmPushModal(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void executePush()}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
              >
                Confirm &amp; Push to GitHub
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
