import { FormEvent, useState } from 'react';
import {
  ArrowRight,
  Download,
  FolderOpen,
  FolderPlus,
  Github,
  MessageSquareCode,
  Play,
  Rocket,
  Send,
} from 'lucide-react';
import {
  BuildRunItem,
  ChatMessage,
  PendingOperation,
  ProjectFile,
  ProjectSummary,
  ReleaseRecord,
  SyncHistoryItem,
  WorkspaceTab,
} from '../types';
import { ChatPanel } from './ChatPanel';
import { PreviewPanel } from './PreviewPanel';
import { PushPanel } from './PushPanel';
import { UpdatePanel } from './UpdatePanel';

interface DashboardWorkspaceProps {
  projects: ProjectSummary[];
  activeProject: ProjectSummary | null;
  files: ProjectFile[];
  messages: ChatMessage[];
  syncHistory: SyncHistoryItem[];
  buildRuns: BuildRunItem[];
  activeTab: WorkspaceTab;
  sendingChat: boolean;
  savingCheckpoint: boolean;
  pendingProposal: {
    operations: PendingOperation[];
    screens: string[];
    summary: string;
  } | null;
  onSelectTab: (tab: WorkspaceTab) => void;
  onSelectProject: (projectId: string) => void;
  onQuickPromptSubmit: (prompt: string) => Promise<void>;
  onApprovePending: () => Promise<void>;
  onDiscardPending: () => void;
  onRestoreSnapshot: (snapshotId: string) => Promise<void>;
  onSaveCheckpoint: () => Promise<void>;
  onFilesUpdated: (files: ProjectFile[]) => void;
  onBuildRunsUpdated: (runs: BuildRunItem[]) => void;
  onProjectUpdated: (
    project: ProjectSummary,
    extra?: { syncHistory?: SyncHistoryItem[]; releases?: ReleaseRecord[]; buildRuns?: BuildRunItem[] }
  ) => void;
  onOpenNewApp: () => void;
  onOpenMyApps: () => void;
  onJumpToSecuritySettings: () => void;
  onDownloadAndroidProjectZip: () => void;
}

export function DashboardWorkspace({
  projects,
  activeProject,
  files,
  messages,
  syncHistory,
  buildRuns,
  activeTab,
  sendingChat,
  savingCheckpoint,
  pendingProposal,
  onSelectTab,
  onSelectProject,
  onQuickPromptSubmit,
  onApprovePending,
  onDiscardPending,
  onRestoreSnapshot,
  onSaveCheckpoint,
  onFilesUpdated,
  onBuildRunsUpdated,
  onProjectUpdated,
  onOpenNewApp,
  onOpenMyApps,
  onJumpToSecuritySettings,
  onDownloadAndroidProjectZip,
}: DashboardWorkspaceProps) {
  const [heroPrompt, setHeroPrompt] = useState('');

  async function handleHeroSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = heroPrompt.trim();
    if (!trimmed) return;
    setHeroPrompt('');
    onSelectTab('chat');
    await onQuickPromptSubmit(trimmed);
  }

  const actionCards: {
    id: WorkspaceTab;
    title: string;
    subtitle: string;
    icon: typeof MessageSquareCode;
  }[] = [
    {
      id: 'chat',
      title: 'CHAT',
      subtitle: 'AI development, code inspection & fixes',
      icon: MessageSquareCode,
    },
    {
      id: 'preview',
      title: 'PREVIEW',
      subtitle: activeProject?.hasUnsavedPreviewChanges
        ? 'Unsaved preview changes ready to inspect'
        : 'Interactive multi-screen mobile preview',
      icon: Play,
    },
    {
      id: 'push',
      title: 'PUSH',
      subtitle: activeProject?.githubConnection
        ? `${activeProject.githubConnection.repoOwner}/${activeProject.githubConnection.repoName}`
        : 'Connect & sync with GitHub repository',
      icon: Github,
    },
    {
      id: 'update',
      title: 'UPDATE',
      subtitle: activeProject
        ? `Release v${activeProject.versionName} (${activeProject.versionCode}) · Personal & Release Build`
        : 'Android build & release management',
      icon: Rocket,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Active Project Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          {activeProject ? (
            <>
              <div
                className="w-9 h-9 rounded-xl text-white font-display font-bold flex items-center justify-center shrink-0"
                style={{ backgroundColor: activeProject.iconColor }}
              >
                {activeProject.iconLetter}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <select
                    aria-label="Switch active project"
                    value={activeProject.id}
                    onChange={(e) => onSelectProject(e.target.value)}
                    className="font-display font-bold text-lg text-slate-900 bg-transparent border-0 focus:outline-none cursor-pointer pr-2"
                  >
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="text-xs text-slate-500 flex flex-wrap items-center gap-2 font-mono">
                  <span>{activeProject.packageId}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">
                    v{activeProject.versionName} ({activeProject.versionCode})
                  </span>
                </div>
              </div>
            </>
          ) : (
            <div>
              <h1 className="text-xl font-bold text-slate-900">Utopian AI Studio</h1>
              <p className="text-xs text-slate-500">
                Create a new Android application or open an existing project from My Apps.
              </p>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onDownloadAndroidProjectZip}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold tracking-wide whitespace-nowrap cursor-pointer shadow-xs"
          >
            <Download className="w-3.5 h-3.5" />
            DOWNLOAD ANDROID PROJECT ZIP
          </button>
          <button
            type="button"
            onClick={onOpenMyApps}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 whitespace-nowrap cursor-pointer"
          >
            <FolderOpen className="w-3.5 h-3.5" />
            My Apps ({projects.length})
          </button>
          <button
            type="button"
            onClick={onOpenNewApp}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
          >
            <FolderPlus className="w-3.5 h-3.5" />
            Build New App
          </button>
        </div>
      </div>

      {/* Large AI Prompt Input Field */}
      <form
        onSubmit={handleHeroSubmit}
        className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-xs space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="studio-main-prompt"
            className="text-sm font-semibold text-slate-900"
          >
            {activeProject
              ? `Build or update ${activeProject.name}`
              : 'Describe your Android application idea'}
          </label>
          <span className="text-xs text-slate-500 hidden sm:inline">
            {activeProject
              ? 'Inspects existing Kotlin & preview code before editing'
              : 'Creates an isolated project workspace'}
          </span>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            id="studio-main-prompt"
            type="text"
            value={heroPrompt}
            onChange={(e) => setHeroPrompt(e.target.value)}
            placeholder={
              activeProject
                ? 'Ask Utopian AI to add a screen, refine UI spacing, inspect source code, or fix an issue...'
                : 'e.g. Build an offline-first inventory tracker with barcode entry and daily reports...'
            }
            className="flex-1 px-4 py-3 text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600"
          />
          <button
            type="submit"
            disabled={sendingChat || !heroPrompt.trim()}
            className="px-5 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Send className="w-4 h-4" />
            {sendingChat
              ? 'Processing...'
              : activeProject
              ? 'Run in Chat'
              : 'Create & Build App'}
          </button>
        </div>
      </form>

      {/* Four Main Action Buttons */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {actionCards.map((card) => {
          const Icon = card.icon;
          const isActive = activeTab === card.id;
          return (
            <button
              key={card.id}
              type="button"
              onClick={() => onSelectTab(card.id)}
              className={`text-left p-4 sm:p-5 rounded-2xl border transition-all cursor-pointer flex flex-col justify-between gap-3 ${
                isActive
                  ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                  : 'bg-white text-slate-900 border-slate-200 hover:border-emerald-600/60 hover:bg-slate-50/60'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div
                  className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                    isActive
                      ? 'bg-white/20 text-white'
                      : 'bg-emerald-50 text-emerald-700'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                </div>
                <ArrowRight
                  className={`w-4 h-4 ${
                    isActive ? 'text-white/80' : 'text-slate-400'
                  }`}
                />
              </div>
              <div>
                <div className="font-display text-sm sm:text-base font-bold tracking-tight">
                  {card.title}
                </div>
                <div
                  className={`text-xs mt-0.5 line-clamp-1 ${
                    isActive ? 'text-emerald-50' : 'text-slate-500'
                  }`}
                >
                  {card.subtitle}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Active Workflow Panel */}
      {!activeProject ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-4">
          <h2 className="text-lg font-semibold text-slate-900">
            No Active Project Selected
          </h2>
          <p className="text-sm text-slate-500 max-w-md mx-auto">
            Enter an idea in the prompt box above, create a dedicated project via Build New App, or open one of your saved applications from My Apps.
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-1">
            <button
              type="button"
              onClick={onOpenNewApp}
              className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold cursor-pointer"
            >
              Build New App
            </button>
            {projects.length > 0 && (
              <button
                type="button"
                onClick={onOpenMyApps}
                className="px-4 py-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-sm font-semibold text-slate-800 cursor-pointer"
              >
                Open My Apps ({projects.length})
              </button>
            )}
          </div>
        </div>
      ) : (
        <div>
          {activeTab === 'chat' && (
            <ChatPanel
              project={activeProject}
              files={files}
              messages={messages}
              sending={sendingChat}
              pendingProposal={pendingProposal}
              onSendPrompt={onQuickPromptSubmit}
              onApprovePending={onApprovePending}
              onDiscardPending={onDiscardPending}
              onRestoreSnapshot={onRestoreSnapshot}
            />
          )}
          {activeTab === 'preview' && (
            <PreviewPanel
              project={activeProject}
              files={files}
              savingCheckpoint={savingCheckpoint}
              onSaveCheckpoint={onSaveCheckpoint}
              onJumpToChat={() => onSelectTab('chat')}
            />
          )}
          {activeTab === 'push' && (
            <PushPanel
              project={activeProject}
              syncHistory={syncHistory}
              buildRuns={buildRuns}
              onFilesUpdated={onFilesUpdated}
              onBuildRunsUpdated={onBuildRunsUpdated}
              onProjectUpdated={(updatedProj, updatedHistory) =>
                onProjectUpdated(updatedProj, { syncHistory: updatedHistory })
              }
            />
          )}
          {activeTab === 'update' && (
            <UpdatePanel
              project={activeProject}
              buildRuns={buildRuns}
              onBuildRunsUpdated={onBuildRunsUpdated}
              onProjectUpdated={(updatedProj) => onProjectUpdated(updatedProj)}
              onJumpToSecuritySettings={onJumpToSecuritySettings}
            />
          )}
        </div>
      )}
    </div>
  );
}
