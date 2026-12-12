import { FormEvent, useEffect, useState } from 'react';
import {
  Archive,
  Cpu,
  Download,
  FolderOpen,
  FolderPlus,
  Github,
  KeyRound,
  RotateCcw,
  Shield,
  Sliders,
  User,
} from 'lucide-react';
import { apiRequest, downloadProtectedFile } from '../api';
import {
  AuthUser,
  GitHubAccountInfo,
  ProjectSummary,
  SnapshotItem,
  UserPreferences,
} from '../types';

type SettingsTab =
  | 'account'
  | 'github'
  | 'ai'
  | 'build'
  | 'security'
  | 'preferences'
  | 'backup';

interface SettingsViewProps {
  user: AuthUser;
  activeProject: ProjectSummary | null;
  snapshots: SnapshotItem[];
  onUserUpdated: (user: AuthUser) => void;
  onBuildNewApp: () => void;
  onOpenMyApps: () => void;
  onRestoreSnapshot: (snapshotId: string) => Promise<void>;
  onCreateSnapshot: (label: string) => Promise<void>;
  onDownloadAndroidProjectZip: () => void;
}

export function SettingsView({
  user,
  activeProject,
  snapshots,
  onUserUpdated,
  onBuildNewApp,
  onOpenMyApps,
  onRestoreSnapshot,
  onCreateSnapshot,
  onDownloadAndroidProjectZip,
}: SettingsViewProps) {
  const [tab, setTab] = useState<SettingsTab>('build');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Account state
  const [displayName, setDisplayName] = useState(user.name);

  // GitHub state
  const [ghAccount, setGhAccount] = useState<GitHubAccountInfo | null>(null);
  const [patInput, setPatInput] = useState('');

  // Preferences / AI state
  const [prefs, setPrefs] = useState<UserPreferences>(user.preferences);

  // Signing & Play Console state
  const [keyAlias, setKeyAlias] = useState('upload');
  const [keystoreFilename, setKeystoreFilename] = useState('upload-keystore.jks');
  const [storePass, setStorePass] = useState('');
  const [keyPass, setKeyPass] = useState('');
  const [playSaJson, setPlaySaJson] = useState('');
  const [playEmail, setPlayEmail] = useState<string | null>(null);

  // Backup state
  const [backupLabel, setBackupLabel] = useState('');

  useEffect(() => {
    void loadIntegrations();
  }, []);

  async function loadIntegrations() {
    try {
      const [gh, play] = await Promise.all([
        apiRequest<{ connected: boolean; account: GitHubAccountInfo | null }>('/api/github/account'),
        apiRequest<{ configured: boolean; config: { service_account_email: string } | null }>(
          '/api/play/config'
        ),
      ]);
      setGhAccount(gh.account);
      setPlayEmail(play.config?.service_account_email || null);
    } catch {
      // ignore transient error
    }
  }

  async function saveProfile(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({ name: displayName }),
      });
      onUserUpdated({ ...user, name: displayName.trim() });
      setNotice('Account profile updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update profile.');
    }
  }

  async function savePreferences(updated: UserPreferences) {
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ preferences: UserPreferences }>('/api/preferences', {
        method: 'PUT',
        body: JSON.stringify(updated),
      });
      setPrefs(res.preferences);
      onUserUpdated({ ...user, preferences: res.preferences });
      setNotice('Studio preferences saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save preferences.');
    }
  }

  async function connectGitHub(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ account: GitHubAccountInfo }>('/api/github/account', {
        method: 'POST',
        body: JSON.stringify({ token: patInput }),
      });
      setGhAccount(res.account);
      setPatInput('');
      setNotice(`Connected GitHub account @${res.account.github_username}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'GitHub authentication failed.');
    }
  }

  async function disconnectGitHub() {
    setError(null);
    setNotice(null);
    await apiRequest('/api/github/account', { method: 'DELETE' });
    setGhAccount(null);
    setNotice('GitHub credentials removed from backend vault.');
  }

  async function saveSigningConfig(e: FormEvent) {
    e.preventDefault();
    if (!activeProject) return;
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/projects/${activeProject.id}/release/signing`, {
        method: 'POST',
        body: JSON.stringify({
          keyAlias,
          keystoreFilename,
          storePassword: storePass,
          keyPassword: keyPass,
        }),
      });
      setStorePass('');
      setKeyPass('');
      setNotice(`Encrypted Android upload key saved for ${activeProject.packageId}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save signing credentials.');
    }
  }

  async function savePlayServiceAccount(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ serviceAccountEmail: string }>('/api/play/config', {
        method: 'POST',
        body: JSON.stringify({ serviceAccountJson: playSaJson }),
      });
      setPlayEmail(res.serviceAccountEmail);
      setPlaySaJson('');
      setNotice(`Google Play Service Account (${res.serviceAccountEmail}) stored securely.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid Service Account JSON.');
    }
  }

  const menuItems: { id: SettingsTab; label: string; icon: typeof User }[] = [
    { id: 'build', label: 'Build Settings', icon: FolderPlus },
    { id: 'account', label: 'Personal Profile', icon: User },
    { id: 'github', label: 'GitHub Connections', icon: Github },
    { id: 'ai', label: 'AI Settings', icon: Cpu },
    { id: 'security', label: 'Security Settings', icon: Shield },
    { id: 'preferences', label: 'Application Preferences', icon: Sliders },
    { id: 'backup', label: 'Backup & Restore', icon: Archive },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Studio Settings</h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Manage your private personal profile, encrypted GitHub & signing vaults, build configuration, and local project backups.
        </p>
      </div>

      {error && (
        <div className="p-3.5 rounded-2xl bg-red-50 border border-red-200 text-sm text-red-700">
          {error}
        </div>
      )}
      {notice && (
        <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-900">
          {notice}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Settings Navigation */}
        <aside className="lg:col-span-3 bg-white border border-slate-200 rounded-2xl p-2.5 h-fit space-y-1">
          {menuItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id);
                  setError(null);
                  setNotice(null);
                }}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-emerald-50 text-emerald-800 font-semibold'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </aside>

        {/* Settings Panel Content */}
        <div className="lg:col-span-9 bg-white border border-slate-200 rounded-2xl p-6 sm:p-8">
          {tab === 'build' && (
            <div className="space-y-6">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">Build Settings</h2>
                <p className="text-sm text-slate-500">
                  Start a completely new isolated Android project or open an existing saved application from your library.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <button
                  type="button"
                  onClick={onBuildNewApp}
                  className="text-left p-6 rounded-2xl border border-slate-200 hover:border-emerald-600 bg-slate-50/60 hover:bg-emerald-50/40 transition-colors space-y-3 cursor-pointer"
                >
                  <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center">
                    <FolderPlus className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-semibold text-slate-900">
                      A. Build New App
                    </h3>
                    <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                      Create an independent application with a unique project ID, starter Jetpack Compose source tree, and dedicated chat workspace.
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={onOpenMyApps}
                  className="text-left p-6 rounded-2xl border border-slate-200 hover:border-emerald-600 bg-slate-50/60 hover:bg-emerald-50/40 transition-colors space-y-3 cursor-pointer"
                >
                  <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center">
                    <FolderOpen className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-semibold text-slate-900">
                      B. My Apps
                    </h3>
                    <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                      Browse all previously saved applications, switch projects seamlessly, and restore conversations, GitHub links, and release records.
                    </p>
                  </div>
                </button>
              </div>

              <div className="pt-4 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Default minSdk
                  </label>
                  <input
                    type="number"
                    min={21}
                    max={35}
                    value={prefs.defaultMinSdk}
                    onChange={(e) =>
                      setPrefs({ ...prefs, defaultMinSdk: Number(e.target.value) })
                    }
                    className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-xl tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Default targetSdk
                  </label>
                  <input
                    type="number"
                    min={33}
                    max={36}
                    value={prefs.defaultTargetSdk}
                    onChange={(e) =>
                      setPrefs({ ...prefs, defaultTargetSdk: Number(e.target.value) })
                    }
                    className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-xl tabular-nums"
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={() => void savePreferences(prefs)}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
              >
                Save SDK Defaults
              </button>
            </div>
          )}

          {tab === 'account' && (
            <div className="space-y-6 max-w-lg">
              <form onSubmit={saveProfile} className="space-y-4">
                <div>
                  <h2 className="text-lg font-semibold text-slate-900">Personal Profile</h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Utopian AI opens directly into your private local workspace without a mandatory login screen. GitHub credentials remain separate.
                  </p>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Personal Owner Identity
                  </label>
                  <input
                    type="text"
                    disabled
                    value={user.email}
                    className="w-full px-3.5 py-2 text-sm font-mono border border-slate-200 rounded-xl bg-slate-50 text-slate-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Display Name
                  </label>
                  <input
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-xl"
                  />
                </div>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                >
                  Save Profile
                </button>
              </form>
            </div>
          )}

          {tab === 'github' && (
            <div className="space-y-6 max-w-xl">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">GitHub Connections</h2>
                <p className="text-sm text-slate-500">
                  Personal Access Tokens are AES-256-GCM encrypted on the backend and never exposed to client storage.
                </p>
              </div>
              {ghAccount ? (
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-sm font-semibold text-slate-900">
                      Connected as @{ghAccount.github_username}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5 tabular-nums">
                      Authenticated on {new Date(ghAccount.connected_at).toLocaleString()}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void disconnectGitHub()}
                    className="px-3.5 py-2 rounded-xl border border-red-200 text-red-600 hover:bg-red-50 text-xs font-semibold cursor-pointer"
                  >
                    Disconnect
                  </button>
                </div>
              ) : (
                <form onSubmit={connectGitHub} className="space-y-3">
                  <label className="block text-xs font-semibold text-slate-700">
                    Connect GitHub Personal Access Token
                  </label>
                  <input
                    type="password"
                    required
                    value={patInput}
                    onChange={(e) => setPatInput(e.target.value)}
                    placeholder="ghp_..."
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl"
                  />
                  <button
                    type="submit"
                    className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    Verify & Store Token
                  </button>
                </form>
              )}
            </div>
          )}

          {tab === 'ai' && (
            <div className="space-y-5 max-w-lg">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">AI Settings</h2>
                <p className="text-sm text-slate-500">
                  Configure how Utopian AI inspects existing Android code and plans architectural edits.
                </p>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Reasoning Depth
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(['LOW', 'MEDIUM', 'HIGH'] as const).map((depth) => (
                    <button
                      key={depth}
                      type="button"
                      onClick={() => setPrefs({ ...prefs, thinkingDepth: depth })}
                      className={`py-2.5 px-3 rounded-xl border text-xs font-semibold transition-colors cursor-pointer ${
                        prefs.thinkingDepth === depth
                          ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                          : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {depth}
                    </button>
                  ))}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void savePreferences(prefs)}
                className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
              >
                Save AI Configuration
              </button>
            </div>
          )}

          {tab === 'security' && (
            <div className="space-y-8 max-w-xl">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">Security Settings</h2>
                <p className="text-sm text-slate-500">
                  Store Android release upload keys and Google Play Developer API service credentials in the encrypted backend vault.
                </p>
              </div>

              <form onSubmit={saveSigningConfig} className="space-y-3 p-5 rounded-2xl bg-slate-50 border border-slate-200">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <KeyRound className="w-4 h-4 text-emerald-600" />
                  Android Upload Signing Key ({activeProject ? activeProject.packageId : 'Select a project'})
                </div>
                {activeProject ? (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input
                        type="text"
                        required
                        value={keyAlias}
                        onChange={(e) => setKeyAlias(e.target.value)}
                        placeholder="Key Alias (e.g. upload)"
                        className="px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white"
                      />
                      <input
                        type="text"
                        required
                        value={keystoreFilename}
                        onChange={(e) => setKeystoreFilename(e.target.value)}
                        placeholder="Keystore filename"
                        className="px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white"
                      />
                      <input
                        type="password"
                        required
                        value={storePass}
                        onChange={(e) => setStorePass(e.target.value)}
                        placeholder="Keystore password"
                        className="px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white"
                      />
                      <input
                        type="password"
                        required
                        value={keyPass}
                        onChange={(e) => setKeyPass(e.target.value)}
                        placeholder="Key password"
                        className="px-3 py-2 text-xs border border-slate-200 rounded-xl bg-white"
                      />
                    </div>
                    <button
                      type="submit"
                      className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                    >
                      Encrypt & Save Signing Identity
                    </button>
                  </>
                ) : (
                  <p className="text-xs text-slate-500">
                    Open a project in My Apps to configure its signing key.
                  </p>
                )}
              </form>

              <form onSubmit={savePlayServiceAccount} className="space-y-3 p-5 rounded-2xl bg-slate-50 border border-slate-200">
                <div className="text-sm font-semibold text-slate-900">
                  Google Play Developer API Service Account
                </div>
                {playEmail && (
                  <p className="text-xs text-emerald-700 font-mono">
                    Configured: {playEmail}
                  </p>
                )}
                <textarea
                  rows={4}
                  required
                  value={playSaJson}
                  onChange={(e) => setPlaySaJson(e.target.value)}
                  placeholder='Paste Google Play Console Service Account JSON ({ "client_email": ..., "private_key": ... })'
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-xl bg-white"
                />
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
                >
                  Save Encrypted Service Account
                </button>
              </form>
            </div>
          )}

          {tab === 'preferences' && (
            <div className="space-y-5 max-w-lg">
              <h2 className="text-lg font-semibold text-slate-900">Application Preferences</h2>
              <label className="flex items-center justify-between p-4 rounded-xl border border-slate-200 cursor-pointer">
                <div>
                  <div className="text-sm font-medium text-slate-900">
                    Auto-Backup Before AI Edits
                  </div>
                  <div className="text-xs text-slate-500">
                    Automatically snapshot project files before applying AI modifications.
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={prefs.autoBackupBeforeEdit}
                  onChange={(e) =>
                    setPrefs({ ...prefs, autoBackupBeforeEdit: e.target.checked })
                  }
                  className="w-4 h-4 text-emerald-600 rounded"
                />
              </label>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Default Preview Device Size
                </label>
                <select
                  value={prefs.defaultPreviewDevice}
                  onChange={(e) =>
                    setPrefs({
                      ...prefs,
                      defaultPreviewDevice: e.target.value as UserPreferences['defaultPreviewDevice'],
                    })
                  }
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-xl bg-white"
                >
                  <option value="compact">Compact Android (340px)</option>
                  <option value="standard">Standard Android (390px)</option>
                  <option value="tablet">Android Tablet (740px)</option>
                </select>
              </div>

              <button
                type="button"
                onClick={() => void savePreferences(prefs)}
                className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
              >
                Save Preferences
              </button>
            </div>
          )}

          {tab === 'backup' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold text-slate-900">Backup and Restore</h2>
                  <p className="text-sm text-slate-500">
                    {activeProject
                      ? `Manage point-in-time snapshots and source exports for ${activeProject.name}.`
                      : 'Open a project from My Apps to manage its snapshots.'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={onDownloadAndroidProjectZip}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold tracking-wide cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    DOWNLOAD ANDROID PROJECT ZIP
                  </button>
                  {activeProject && (
                    <button
                      type="button"
                      onClick={() =>
                        void downloadProtectedFile(
                          `/api/projects/${activeProject.id}/export-zip`,
                          `${activeProject.packageId}-project.zip`
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Export App ZIP
                    </button>
                  )}
                </div>
              </div>

              {activeProject && (
                <>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={backupLabel}
                      onChange={(e) => setBackupLabel(e.target.value)}
                      placeholder="Optional backup label (e.g. Before navigation refactor)"
                      className="flex-1 px-3.5 py-2 text-sm border border-slate-200 rounded-xl"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        await onCreateSnapshot(backupLabel);
                        setBackupLabel('');
                        setNotice('Manual project snapshot created.');
                      }}
                      className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                    >
                      Create Snapshot Now
                    </button>
                  </div>

                  <div className="space-y-2 max-h-96 overflow-y-auto">
                    {snapshots.map((snap) => (
                      <div
                        key={snap.id}
                        className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3"
                      >
                        <div>
                          <div className="text-sm font-medium text-slate-900">{snap.label}</div>
                          <div className="text-xs text-slate-500 tabular-nums">
                            {snap.trigger_type.replace(/_/g, ' ')} ·{' '}
                            {new Date(snap.created_at).toLocaleString()}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void onRestoreSnapshot(snap.id)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-slate-800 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5 text-emerald-600" />
                          Restore
                        </button>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
