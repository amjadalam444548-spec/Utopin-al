import { FormEvent, useState } from 'react';
import { ArrowLeft, FolderPlus } from 'lucide-react';
import { apiRequest } from '../api';
import { ProjectSummary } from '../types';

interface BuildNewAppViewProps {
  onCreated: (project: ProjectSummary) => void;
  onCancel: () => void;
}

const ACCENT_COLORS = [
  '#16A34A',
  '#0D9488',
  '#0284C7',
  '#4F46E5',
  '#D97706',
  '#059669',
];

export function BuildNewAppView({ onCreated, onCancel }: BuildNewAppViewProps) {
  const [name, setName] = useState('');
  const [packageId, setPackageId] = useState('');
  const [initialPrompt, setInitialPrompt] = useState('');
  const [iconColor, setIconColor] = useState(ACCENT_COLORS[0]);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const suggestedPkg = `com.utopian.${
    name
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 18) || 'myapp'
  }`;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim() || creating) return;
    setCreating(true);
    setError(null);
    try {
      const res = await apiRequest<{ project: ProjectSummary; aiWarning?: string | null }>(
        '/api/projects',
        {
          method: 'POST',
          body: JSON.stringify({
            name: name.trim(),
            packageId: packageId.trim() || suggestedPkg,
            initialPrompt: initialPrompt.trim(),
            iconColor,
          }),
        }
      );
      onCreated(res.project);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create project.');
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="max-w-2xl mx-auto space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Build New App</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Create an isolated Android project with its own source tree, chat history, GitHub binding, and release identity.
          </p>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back
        </button>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8">
        {error && (
          <div className="mb-5 p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Application Name
              </label>
              <input
                type="text"
                required
                maxLength={60}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Field Ledger"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Android Package ID (applicationId)
              </label>
              <input
                type="text"
                value={packageId}
                onChange={(e) => setPackageId(e.target.value)}
                placeholder={suggestedPkg}
                className="w-full px-3.5 py-2.5 text-sm font-mono border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-2">
              App Icon Accent
            </label>
            <div className="flex items-center gap-3">
              <div
                className="w-11 h-11 rounded-xl text-white font-display font-bold text-lg flex items-center justify-center shrink-0"
                style={{ backgroundColor: iconColor }}
              >
                {name.trim().charAt(0).toUpperCase() || 'U'}
              </div>
              <div className="flex flex-wrap gap-2">
                {ACCENT_COLORS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    aria-label={`Select color ${color}`}
                    onClick={() => setIconColor(color)}
                    className={`w-7 h-7 rounded-lg transition-transform cursor-pointer ${
                      iconColor === color ? 'ring-2 ring-offset-2 ring-slate-900 scale-105' : ''
                    }`}
                    style={{ backgroundColor: color }}
                  />
                ))}
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Initial Development Prompt (Optional)
            </label>
            <textarea
              rows={5}
              value={initialPrompt}
              onChange={(e) => setInitialPrompt(e.target.value)}
              placeholder="Describe the screens, features, navigation, and workflow for your Android app (e.g., an offline-ready expense tracker with categories, quick receipt entry, and monthly summary view)..."
              className="w-full px-3.5 py-3 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          <div className="pt-2 flex items-center justify-end gap-3">
            <button
              type="button"
              onClick={onCancel}
              className="px-4 py-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-sm font-medium text-slate-700 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creating || !name.trim()}
              className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <FolderPlus className="w-4 h-4" />
              {creating ? 'Generating Android Workspace...' : 'Create Project & Open Studio'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
