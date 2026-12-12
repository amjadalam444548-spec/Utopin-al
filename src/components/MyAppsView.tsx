import { useMemo, useState } from 'react';
import { ArrowRight, FolderPlus, GitBranch, Package, Search } from 'lucide-react';
import { ProjectSummary } from '../types';

interface MyAppsViewProps {
  projects: ProjectSummary[];
  activeProjectId: string | null;
  onOpenProject: (projectId: string) => void;
  onCreateNew: () => void;
}

export function MyAppsView({
  projects,
  activeProjectId,
  onOpenProject,
  onCreateNew,
}: MyAppsViewProps) {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'synced' | 'release_ready'>('all');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return projects.filter((p) => {
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.packageId.toLowerCase().includes(q) ||
        (p.githubConnection &&
          `${p.githubConnection.repoOwner}/${p.githubConnection.repoName}`
            .toLowerCase()
            .includes(q))
      );
    });
  }, [projects, query, statusFilter]);

  function statusLabel(status: ProjectSummary['status']) {
    if (status === 'synced') return 'Synced to GitHub';
    if (status === 'release_ready') return 'Release Ready';
    if (status === 'active') return 'In Development';
    return 'Draft';
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">My Apps</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Select any application to restore its full conversation history, source files, live preview, GitHub link, and release timeline.
          </p>
        </div>
        <button
          type="button"
          onClick={onCreateNew}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <FolderPlus className="w-4 h-4" />
          Build New App
        </button>
      </div>

      {/* Search & Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-3 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by app name, package ID, or repository..."
            className="w-full pl-10 pr-3.5 py-2 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-600"
          />
        </div>
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl overflow-x-auto">
          {[
            { id: 'all', label: 'All' },
            { id: 'active', label: 'Active' },
            { id: 'synced', label: 'Synced' },
            { id: 'release_ready', label: 'Release Ready' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id as typeof statusFilter)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                statusFilter === tab.id
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Application Cards */}
      {filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center max-w-lg mx-auto">
          <Package className="w-9 h-9 text-emerald-600 mx-auto mb-3" />
          <h3 className="text-base font-semibold text-slate-900 mb-1">
            {projects.length === 0 ? 'No Android apps yet' : 'No matching applications'}
          </h3>
          <p className="text-sm text-slate-500 mb-5">
            {projects.length === 0
              ? 'Create your first Android project to start building with Utopian AI.'
              : 'Try adjusting your search query or status filter.'}
          </p>
          {projects.length === 0 && (
            <button
              type="button"
              onClick={onCreateNew}
              className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold cursor-pointer"
            >
              Create First App
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((app) => {
            const isCurrent = app.id === activeProjectId;
            return (
              <button
                key={app.id}
                type="button"
                onClick={() => onOpenProject(app.id)}
                className={`text-left bg-white rounded-2xl p-5 border transition-colors flex flex-col justify-between gap-4 cursor-pointer ${
                  isCurrent
                    ? 'border-emerald-600 ring-1 ring-emerald-600'
                    : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className="w-11 h-11 rounded-xl text-white font-display font-bold text-lg flex items-center justify-center shrink-0"
                        style={{ backgroundColor: app.iconColor }}
                      >
                        {app.iconLetter}
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-base font-semibold text-slate-900 truncate">
                          {app.name}
                        </h3>
                        <p className="text-xs font-mono text-slate-500 truncate">
                          {app.packageId}
                        </p>
                      </div>
                    </div>
                    <span className="text-xs font-medium text-emerald-700 whitespace-nowrap shrink-0">
                      {statusLabel(app.status)}
                    </span>
                  </div>

                  {app.description && (
                    <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed">
                      {app.description}
                    </p>
                  )}
                </div>

                <div className="pt-3 border-t border-slate-100 space-y-2 text-xs text-slate-500">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 truncate">
                      <GitBranch className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      {app.githubConnection
                        ? `${app.githubConnection.repoOwner}/${app.githubConnection.repoName} · ${app.githubConnection.branch}`
                        : 'GitHub not connected'}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 tabular-nums text-[11px]">
                    <span>
                      Updated {new Date(app.updatedAt).toLocaleDateString()}
                    </span>
                    <span>
                      {app.lastPushedAt
                        ? `Pushed ${new Date(app.lastPushedAt).toLocaleDateString()}`
                        : 'Never pushed'}
                    </span>
                    <span>
                      {app.latestReleaseVersion || `v${app.versionName} (${app.versionCode})`}
                    </span>
                  </div>

                  <div className="pt-1 flex items-center justify-between text-xs font-semibold text-emerald-700">
                    <span>{isCurrent ? 'Active Workspace' : 'Open Workspace'}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
