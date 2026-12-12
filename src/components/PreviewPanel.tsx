import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookmarkCheck,
  CheckCircle2,
  Eye,
  MonitorSmartphone,
  RefreshCw,
  Smartphone,
  Tablet,
} from 'lucide-react';
import { ProjectFile, ProjectSummary } from '../types';

interface PreviewPanelProps {
  project: ProjectSummary;
  files: ProjectFile[];
  savingCheckpoint: boolean;
  onSaveCheckpoint: () => Promise<void>;
  onJumpToChat: () => void;
}

export function PreviewPanel({
  project,
  files,
  savingCheckpoint,
  onSaveCheckpoint,
  onJumpToChat,
}: PreviewPanelProps) {
  const [device, setDevice] = useState<'compact' | 'standard' | 'tablet'>('standard');
  const [activeScreen, setActiveScreen] = useState<string>(project.screens[0] || 'Home');
  const [inspectOpen, setInspectOpen] = useState(true);
  const [refreshCounter, setRefreshCounter] = useState(0);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  const previewFile = useMemo(
    () => files.find((f) => f.path === 'preview/app.html'),
    [files]
  );

  const screens = useMemo(() => {
    if (project.screens && project.screens.length > 0) return project.screens;
    return ['Home'];
  }, [project.screens]);

  useEffect(() => {
    setActiveScreen(screens[0] || 'Home');
  }, [project.id, screens]);

  useEffect(() => {
    function handleMessage(ev: MessageEvent) {
      if (ev.data && ev.data.type === 'utopian_screen_change' && typeof ev.data.screen === 'string') {
        setActiveScreen(ev.data.screen);
      }
    }
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, []);

  function navigateToScreen(screen: string) {
    setActiveScreen(screen);
    iframeRef.current?.contentWindow?.postMessage(
      { type: 'utopian_navigate', screen },
      '*'
    );
  }

  const frameWidthClass =
    device === 'compact'
      ? 'w-[340px]'
      : device === 'tablet'
      ? 'w-full max-w-[740px]'
      : 'w-[390px]';

  const composeScreens = files.filter(
    (f) => f.path.endsWith('.kt') && f.path.includes('/screens/')
  );

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="bg-white border border-slate-200 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
            <button
              type="button"
              onClick={() => setDevice('compact')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                device === 'compact' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              340px
            </button>
            <button
              type="button"
              onClick={() => setDevice('standard')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                device === 'standard' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              <MonitorSmartphone className="w-3.5 h-3.5" />
              390px
            </button>
            <button
              type="button"
              onClick={() => setDevice('tablet')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                device === 'tablet' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              <Tablet className="w-3.5 h-3.5" />
              Tablet
            </button>
          </div>

          <button
            type="button"
            onClick={() => setRefreshCounter((c) => c + 1)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 transition-colors cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh Preview
          </button>

          <button
            type="button"
            onClick={() => setInspectOpen(!inspectOpen)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-medium transition-colors cursor-pointer ${
              inspectOpen
                ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            {inspectOpen ? 'Hide Inspector' : 'Inspect UI'}
          </button>
        </div>

        {/* Saved vs Unsaved State Indicator */}
        <div className="flex items-center gap-3">
          {project.hasUnsavedPreviewChanges ? (
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-amber-700">
                Unsaved Preview Changes
              </span>
              <button
                type="button"
                disabled={savingCheckpoint}
                onClick={onSaveCheckpoint}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
              >
                <BookmarkCheck className="w-3.5 h-3.5" />
                {savingCheckpoint ? 'Saving...' : 'Save Checkpoint'}
              </button>
            </div>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
              <CheckCircle2 className="w-4 h-4" />
              Changes Saved
            </span>
          )}
        </div>
      </div>

      {/* Main Preview + Inspector Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className={`${inspectOpen ? 'lg:col-span-8' : 'lg:col-span-12'} bg-slate-100 border border-slate-200 rounded-2xl p-4 sm:p-6 flex flex-col items-center`}>
          {/* Screen Navigation Bar */}
          <div className="w-full flex flex-wrap items-center justify-center gap-1.5 mb-4">
            {screens.map((scr) => (
              <button
                key={scr}
                type="button"
                onClick={() => navigateToScreen(scr)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  activeScreen === scr
                    ? 'bg-emerald-600 text-white'
                    : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                {scr}
              </button>
            ))}
          </div>

          {/* Isolated Interactive Android Device Viewport */}
          <div
            className={`${frameWidthClass} max-w-full bg-slate-900 rounded-[2rem] p-2.5 shadow-md transition-all`}
          >
            <div className="bg-white rounded-[1.5rem] overflow-hidden border border-slate-800">
              {previewFile ? (
                <iframe
                  key={`${project.id}-${refreshCounter}-${previewFile.updated_at}`}
                  ref={iframeRef}
                  title={`${project.name} Interactive Preview`}
                  sandbox="allow-scripts"
                  srcDoc={previewFile.content}
                  className="w-full h-[600px] border-0 bg-white block"
                />
              ) : (
                <div className="h-[600px] flex flex-col items-center justify-center p-6 text-center">
                  <p className="text-sm font-medium text-slate-800 mb-2">
                    Interactive preview file not found.
                  </p>
                  <button
                    type="button"
                    onClick={onJumpToChat}
                    className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold cursor-pointer"
                  >
                    Generate Preview in Chat
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* UI Inspector Panel */}
        {inspectOpen && (
          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-2xl p-5 space-y-5">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 mb-1">
                Interface Inspector
              </h3>
              <p className="text-xs text-slate-500">
                Sandboxed mobile runtime synced with your Jetpack Compose workspace.
              </p>
            </div>

            <div className="space-y-2.5 text-xs border-t border-slate-100 pt-4">
              <div className="flex justify-between">
                <span className="text-slate-500">Active Screen</span>
                <span className="font-semibold text-slate-900">{activeScreen}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Package ID</span>
                <span className="font-mono text-slate-800">{project.packageId}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Version</span>
                <span className="tabular-nums text-slate-800">
                  {project.versionName} (Code {project.versionCode})
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Target SDK</span>
                <span className="tabular-nums text-slate-800">API {project.targetSdk}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Sync Status</span>
                <span
                  className={`font-semibold ${
                    project.hasUnsavedPreviewChanges ? 'text-amber-700' : 'text-emerald-700'
                  }`}
                >
                  {project.hasUnsavedPreviewChanges ? 'Unsaved edits' : 'Saved checkpoint'}
                </span>
              </div>
            </div>

            <div className="border-t border-slate-100 pt-4">
              <h4 className="text-xs font-semibold text-slate-800 mb-2">
                Detected Screens ({screens.length})
              </h4>
              <div className="space-y-1.5">
                {screens.map((scr) => (
                  <button
                    key={scr}
                    type="button"
                    onClick={() => navigateToScreen(scr)}
                    className={`w-full text-left px-3 py-2 rounded-xl text-xs flex items-center justify-between transition-colors cursor-pointer ${
                      activeScreen === scr
                        ? 'bg-emerald-50 text-emerald-800 font-semibold'
                        : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <span>{scr}</span>
                    <span className="text-[11px] text-slate-400">Preview</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="border-t border-slate-100 pt-4">
              <h4 className="text-xs font-semibold text-slate-800 mb-2">
                Kotlin Screen Files ({composeScreens.length})
              </h4>
              <div className="space-y-1 max-h-40 overflow-y-auto">
                {composeScreens.map((f) => (
                  <div
                    key={f.path}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-50 text-[11px] font-mono text-slate-700 truncate"
                  >
                    {f.path}
                  </div>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={onJumpToChat}
              className="w-full py-2.5 px-4 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-800 transition-colors cursor-pointer"
            >
              Modify Design in Chat
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
