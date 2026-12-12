import { useEffect, useState } from 'react';
import { Layers } from 'lucide-react';
import { apiRequest } from './api';
import { AndroidZipExportModal } from './components/AndroidZipExportModal';
import { BuildNewAppView } from './components/BuildNewAppView';
import { DashboardWorkspace } from './components/DashboardWorkspace';
import { MyAppsView } from './components/MyAppsView';
import { SettingsView } from './components/SettingsView';
import { TopBar } from './components/TopBar';
import {
  AuthUser,
  BuildRunItem,
  ChatMessage,
  MainSection,
  NotificationItem,
  PendingOperation,
  ProjectFile,
  ProjectSummary,
  ReleaseRecord,
  SnapshotItem,
  SyncHistoryItem,
  WorkspaceTab,
} from './types';

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [bootstrapping, setBootstrapping] = useState(true);
  const [bootstrapError, setBootstrapError] = useState<string | null>(null);

  const [section, setSection] = useState<MainSection>('workspace');
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('chat');

  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [activeProject, setActiveProject] = useState<ProjectSummary | null>(null);
  const [files, setFiles] = useState<ProjectFile[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [snapshots, setSnapshots] = useState<SnapshotItem[]>([]);
  const [syncHistory, setSyncHistory] = useState<SyncHistoryItem[]>([]);
  const [buildRuns, setBuildRuns] = useState<BuildRunItem[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);

  const [loadingProject, setLoadingProject] = useState(false);
  const [sendingChat, setSendingChat] = useState(false);
  const [savingCheckpoint, setSavingCheckpoint] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [pendingProposal, setPendingProposal] = useState<{
    operations: PendingOperation[];
    screens: string[];
    summary: string;
  } | null>(null);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportAutoStartSignal, setExportAutoStartSignal] = useState(0);

  function handleDownloadAndroidProjectZip() {
    setExportModalOpen(true);
    setExportAutoStartSignal((n) => n + 1);
  }

  useEffect(() => {
    void bootstrapStudio();
  }, []);

  async function bootstrapStudio() {
    setBootstrapping(true);
    setBootstrapError(null);
    try {
      const res = await apiRequest<{
        user: AuthUser;
        projects: ProjectSummary[];
        notifications: NotificationItem[];
      }>('/api/studio/bootstrap');
      setUser(res.user);
      setProjects(res.projects);
      setNotifications(res.notifications);
      if (res.projects.length > 0) {
        await openProjectWorkspace(res.projects[0].id);
      }
    } catch (err) {
      setBootstrapError(err instanceof Error ? err.message : 'Failed to load Utopian AI studio.');
    } finally {
      setBootstrapping(false);
    }
  }

  async function refreshNotifications() {
    try {
      const res = await apiRequest<{ notifications: NotificationItem[] }>('/api/notifications');
      setNotifications(res.notifications);
    } catch {
      // ignore
    }
  }

  async function openProjectWorkspace(projectId: string) {
    setLoadingProject(true);
    setBannerError(null);
    setPendingProposal(null);
    try {
      const res = await apiRequest<{
        project: ProjectSummary;
        files: ProjectFile[];
        messages: ChatMessage[];
        snapshots: SnapshotItem[];
        syncHistory: SyncHistoryItem[];
        buildRuns?: BuildRunItem[];
      }>(`/api/projects/${projectId}`);
      setActiveProject(res.project);
      setFiles(res.files);
      setMessages(res.messages);
      setSnapshots(res.snapshots);
      setSyncHistory(res.syncHistory);
      setBuildRuns(res.buildRuns || []);
      setProjects((prev) => {
        const exists = prev.some((p) => p.id === res.project.id);
        return exists
          ? prev.map((p) => (p.id === res.project.id ? res.project : p))
          : [res.project, ...prev];
      });
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to load project.');
    } finally {
      setLoadingProject(false);
    }
  }

  async function handleQuickPrompt(prompt: string) {
    setBannerError(null);
    if (!activeProject) {
      setSendingChat(true);
      try {
        const derivedName =
          prompt
            .split(/\s+/)
            .slice(0, 3)
            .join(' ')
            .replace(/[^a-zA-Z0-9 ]/g, '') || 'Android App';
        const res = await apiRequest<{ project: ProjectSummary }>('/api/projects', {
          method: 'POST',
          body: JSON.stringify({
            name: derivedName,
            initialPrompt: prompt,
          }),
        });
        await openProjectWorkspace(res.project.id);
        await refreshNotifications();
      } catch (err) {
        setBannerError(err instanceof Error ? err.message : 'Failed to create app from prompt.');
      } finally {
        setSendingChat(false);
      }
      return;
    }

    setSendingChat(true);
    try {
      const res = await apiRequest<{
        requiresConfirmation: boolean;
        pendingOperations?: PendingOperation[];
        pendingScreens?: string[];
        summary?: string;
        project?: ProjectSummary;
        files?: ProjectFile[];
        messages: ChatMessage[];
      }>(`/api/projects/${activeProject.id}/chat`, {
        method: 'POST',
        body: JSON.stringify({ prompt }),
      });

      setMessages(res.messages);
      if (res.requiresConfirmation && res.pendingOperations) {
        setPendingProposal({
          operations: res.pendingOperations,
          screens: res.pendingScreens || activeProject.screens,
          summary: res.summary || 'Pending file changes',
        });
      } else {
        setPendingProposal(null);
        if (res.project) {
          setActiveProject(res.project);
          setProjects((prev) =>
            prev.map((p) => (p.id === res.project!.id ? res.project! : p))
          );
        }
        if (res.files) setFiles(res.files);
      }
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'AI request failed.');
    } finally {
      setSendingChat(false);
    }
  }

  async function handleApprovePending() {
    if (!activeProject || !pendingProposal) return;
    setBannerError(null);
    try {
      const res = await apiRequest<{
        project: ProjectSummary;
        files: ProjectFile[];
      }>(`/api/projects/${activeProject.id}/chat/apply-pending`, {
        method: 'POST',
        body: JSON.stringify({
          operations: pendingProposal.operations,
          screens: pendingProposal.screens,
        }),
      });
      setPendingProposal(null);
      setActiveProject(res.project);
      setFiles(res.files);
      setProjects((prev) =>
        prev.map((p) => (p.id === res.project.id ? res.project : p))
      );
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to apply changes.');
    }
  }

  async function handleRestoreSnapshot(snapshotId: string) {
    if (!activeProject) return;
    setBannerError(null);
    try {
      const res = await apiRequest<{
        project: ProjectSummary;
        files: ProjectFile[];
        snapshots: SnapshotItem[];
      }>(`/api/projects/${activeProject.id}/snapshots/${snapshotId}/restore`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setActiveProject(res.project);
      setFiles(res.files);
      setSnapshots(res.snapshots);
      setProjects((prev) =>
        prev.map((p) => (p.id === res.project.id ? res.project : p))
      );
      await refreshNotifications();
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to restore backup.');
    }
  }

  async function handleCreateSnapshot(label: string) {
    if (!activeProject) return;
    const res = await apiRequest<{ snapshots: SnapshotItem[] }>(
      `/api/projects/${activeProject.id}/snapshots`,
      {
        method: 'POST',
        body: JSON.stringify({ label }),
      }
    );
    setSnapshots(res.snapshots);
  }

  async function handleSaveCheckpoint() {
    if (!activeProject) return;
    setSavingCheckpoint(true);
    try {
      const res = await apiRequest<{ project: ProjectSummary }>(
        `/api/projects/${activeProject.id}/save-preview`,
        {
          method: 'POST',
          body: JSON.stringify({}),
        }
      );
      setActiveProject(res.project);
      setProjects((prev) =>
        prev.map((p) => (p.id === res.project.id ? res.project : p))
      );
    } finally {
      setSavingCheckpoint(false);
    }
  }

  function handleProjectUpdated(
    updated: ProjectSummary,
    extra?: {
      syncHistory?: SyncHistoryItem[];
      releases?: ReleaseRecord[];
      buildRuns?: BuildRunItem[];
    }
  ) {
    setActiveProject(updated);
    setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    if (extra?.syncHistory) setSyncHistory(extra.syncHistory);
    if (extra?.buildRuns) setBuildRuns(extra.buildRuns);
    void refreshNotifications();
  }

  if (bootstrapping || !user) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center px-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-8 max-w-md w-full text-center space-y-4">
          <div className="w-11 h-11 rounded-xl bg-emerald-600 text-white flex items-center justify-center mx-auto">
            <Layers className="w-5 h-5" />
          </div>
          <div>
            <h1 className="font-display text-lg font-bold text-slate-900">Utopian AI</h1>
            <p className="text-sm text-slate-500 mt-1">
              {bootstrapError || 'Opening your personal Android development studio...'}
            </p>
          </div>
          {bootstrapError && (
            <button
              type="button"
              onClick={() => void bootstrapStudio()}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
            >
              Retry
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      <TopBar
        user={user}
        activeSection={section}
        onSelectSection={setSection}
        notifications={notifications}
        onMarkNotificationsRead={async () => {
          await apiRequest('/api/notifications/read', { method: 'POST', body: '{}' });
          setNotifications((prev) => prev.map((n) => ({ ...n, is_read: 1 })));
        }}
      />

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6">
        {bannerError && (
          <div className="mb-5 p-3.5 rounded-2xl bg-red-50 border border-red-200 text-sm text-red-700 flex items-center justify-between gap-3">
            <span>{bannerError}</span>
            <button
              type="button"
              onClick={() => setBannerError(null)}
              className="text-xs font-semibold underline shrink-0 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {loadingProject && (
          <div className="mb-5 p-3 rounded-xl bg-white border border-slate-200 text-xs text-slate-600">
            Loading workspace and restoring project state...
          </div>
        )}

        {section === 'workspace' && (
          <DashboardWorkspace
            projects={projects}
            activeProject={activeProject}
            files={files}
            messages={messages}
            syncHistory={syncHistory}
            buildRuns={buildRuns}
            activeTab={activeTab}
            sendingChat={sendingChat}
            savingCheckpoint={savingCheckpoint}
            pendingProposal={pendingProposal}
            onSelectTab={setActiveTab}
            onSelectProject={(pid) => void openProjectWorkspace(pid)}
            onQuickPromptSubmit={handleQuickPrompt}
            onApprovePending={handleApprovePending}
            onDiscardPending={() => setPendingProposal(null)}
            onRestoreSnapshot={handleRestoreSnapshot}
            onSaveCheckpoint={handleSaveCheckpoint}
            onFilesUpdated={(updatedFiles) => setFiles(updatedFiles)}
            onBuildRunsUpdated={(runs) => setBuildRuns(runs)}
            onProjectUpdated={handleProjectUpdated}
            onOpenNewApp={() => setSection('new-app')}
            onOpenMyApps={() => setSection('my-apps')}
            onJumpToSecuritySettings={() => setSection('settings')}
            onDownloadAndroidProjectZip={handleDownloadAndroidProjectZip}
          />
        )}

        {section === 'my-apps' && (
          <MyAppsView
            projects={projects}
            activeProjectId={activeProject?.id || null}
            onOpenProject={async (pid) => {
              await openProjectWorkspace(pid);
              setSection('workspace');
              setActiveTab('chat');
            }}
            onCreateNew={() => setSection('new-app')}
          />
        )}

        {section === 'new-app' && (
          <BuildNewAppView
            onCreated={async (proj) => {
              await openProjectWorkspace(proj.id);
              await refreshNotifications();
              setSection('workspace');
              setActiveTab('preview');
            }}
            onCancel={() => setSection('workspace')}
          />
        )}

        {section === 'settings' && (
          <SettingsView
            user={user}
            activeProject={activeProject}
            snapshots={snapshots}
            onUserUpdated={setUser}
            onBuildNewApp={() => setSection('new-app')}
            onOpenMyApps={() => setSection('my-apps')}
            onRestoreSnapshot={handleRestoreSnapshot}
            onCreateSnapshot={handleCreateSnapshot}
            onDownloadAndroidProjectZip={handleDownloadAndroidProjectZip}
          />
        )}
      </main>

      <AndroidZipExportModal
        open={exportModalOpen}
        autoStartSignal={exportAutoStartSignal}
        onClose={() => setExportModalOpen(false)}
        onExportComplete={() => void refreshNotifications()}
      />
    </div>
  );
}
