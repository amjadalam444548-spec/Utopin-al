import { FormEvent, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Code2,
  FileCode,
  FolderTree,
  History,
  RotateCcw,
  Send,
  X,
} from 'lucide-react';
import { ChatMessage, PendingOperation, ProjectFile, ProjectSummary } from '../types';

interface ChatPanelProps {
  project: ProjectSummary;
  files: ProjectFile[];
  messages: ChatMessage[];
  sending: boolean;
  pendingProposal: {
    operations: PendingOperation[];
    screens: string[];
    summary: string;
  } | null;
  onSendPrompt: (prompt: string) => Promise<void>;
  onApprovePending: () => Promise<void>;
  onDiscardPending: () => void;
  onRestoreSnapshot: (snapshotId: string) => Promise<void>;
}

export function ChatPanel({
  project,
  files,
  messages,
  sending,
  pendingProposal,
  onSendPrompt,
  onApprovePending,
  onDiscardPending,
  onRestoreSnapshot,
}: ChatPanelProps) {
  const [input, setInput] = useState('');
  const [showFiles, setShowFiles] = useState(true);
  const [selectedFilePath, setSelectedFilePath] = useState<string>(
    files[0]?.path || 'app/build.gradle.kts'
  );
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const selectedFile = useMemo(
    () => files.find((f) => f.path === selectedFilePath) || files[0] || null,
    [files, selectedFilePath]
  );

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || sending) return;
    setInput('');
    await onSendPrompt(trimmed);
    setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }), 80);
  }

  function parseChangedFiles(jsonStr: string): {
    added?: string[];
    modified?: string[];
    deleted?: string[];
    pendingApproval?: boolean;
  } {
    try {
      return JSON.parse(jsonStr || '{}');
    } catch {
      return {};
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Left: Persistent AI Conversation */}
      <div className={`${showFiles ? 'lg:col-span-7' : 'lg:col-span-12'} bg-white border border-slate-200 rounded-2xl flex flex-col min-h-[540px] max-h-[720px]`}>
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              AI Development Conversation
            </h3>
            <p className="text-xs text-slate-500">
              {project.name} · {messages.length} saved messages · Auto-backup enabled
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowFiles(!showFiles)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FolderTree className="w-3.5 h-3.5" />
            {showFiles ? 'Hide Source Tree' : 'Inspect Source'}
          </button>
        </div>

        {/* Messages Feed */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {messages.length === 0 ? (
            <div className="py-10 text-center max-w-md mx-auto">
              <Code2 className="w-8 h-8 text-emerald-600 mx-auto mb-3" />
              <h4 className="text-sm font-semibold text-slate-900 mb-1">
                Start developing {project.name}
              </h4>
              <p className="text-xs text-slate-500 mb-4 leading-relaxed">
                Ask Utopian AI to design screens, add Kotlin Compose features, inspect existing files, or resolve build and layout errors.
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                {[
                  'Inspect existing source code and summarize architecture',
                  'Add a dark/light contrast toggle and settings screen',
                  'Add an interactive task creation form with validation',
                ].map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    onClick={() => setInput(suggestion)}
                    className="text-xs px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-emerald-50 hover:border-emerald-300 text-slate-700 transition-colors cursor-pointer"
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => {
              const isUser = msg.role === 'user';
              const meta = parseChangedFiles(msg.changed_files_json);
              const totalTouched =
                (meta.added?.length || 0) +
                (meta.modified?.length || 0) +
                (meta.deleted?.length || 0);

              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[90%] sm:max-w-[82%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                      isUser
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-50 border border-slate-200 text-slate-800'
                    }`}
                  >
                    <div className="whitespace-pre-wrap break-words">{msg.content}</div>
                    {!isUser && (totalTouched > 0 || msg.snapshot_id) && (
                      <div className="mt-3 pt-2.5 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                        <div className="flex flex-wrap items-center gap-2 tabular-nums">
                          {meta.added && meta.added.length > 0 && (
                            <span className="text-emerald-700 font-medium">
                              +{meta.added.length} added
                            </span>
                          )}
                          {meta.modified && meta.modified.length > 0 && (
                            <span className="text-slate-700 font-medium">
                              ~{meta.modified.length} modified
                            </span>
                          )}
                          {meta.deleted && meta.deleted.length > 0 && (
                            <span className="text-red-600 font-medium">
                              -{meta.deleted.length} deleted
                            </span>
                          )}
                        </div>
                        {msg.snapshot_id && (
                          <button
                            type="button"
                            onClick={() => onRestoreSnapshot(msg.snapshot_id!)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 font-medium transition-colors cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" />
                            Restore Pre-Edit Backup
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                  <span className="text-[11px] text-slate-400 mt-1 px-1 tabular-nums">
                    {isUser ? 'You' : 'Utopian AI'} ·{' '}
                    {new Date(msg.created_at).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
              );
            })
          )}

          {/* Confirmation Gate for Destructive Operations */}
          {pendingProposal && (
            <div className="p-4 rounded-2xl border border-amber-300 bg-amber-50 space-y-3">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <h4 className="text-sm font-semibold text-slate-900">
                    Confirm Destructive or Identity Changes
                  </h4>
                  <p className="text-xs text-slate-700 mt-0.5">
                    {pendingProposal.summary}. Review the affected files below before applying:
                  </p>
                </div>
              </div>
              <div className="space-y-1.5 max-h-40 overflow-y-auto">
                {pendingProposal.operations.map((op) => (
                  <div
                    key={op.path + op.action}
                    className="flex items-center justify-between gap-2 px-3 py-1.5 bg-white border border-amber-200 rounded-lg text-xs"
                  >
                    <span className="font-mono text-slate-800 truncate">{op.path}</span>
                    <span
                      className={`font-semibold shrink-0 ${
                        op.action === 'delete' ? 'text-red-600' : 'text-emerald-700'
                      }`}
                    >
                      {op.action === 'delete' ? 'DELETE' : 'MODIFY'}
                    </span>
                  </div>
                ))}
              </div>
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={onApprovePending}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  Create Backup & Apply
                </button>
                <button
                  type="button"
                  onClick={onDiscardPending}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  Cancel Changes
                </button>
              </div>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Chat Input */}
        <form onSubmit={handleSubmit} className="p-4 border-t border-slate-200 bg-slate-50/70 rounded-b-2xl">
          <div className="flex items-end gap-2">
            <textarea
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSubmit(e);
                }
              }}
              placeholder="Describe a feature, design refinement, or error to fix..."
              className="flex-1 resize-none bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              className="h-11 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Send className="w-4 h-4" />
              {sending ? 'Building...' : 'Send'}
            </button>
          </div>
        </form>
      </div>

      {/* Right: Live Project Source Code Inspector */}
      {showFiles && (
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl flex flex-col min-h-[540px] max-h-[720px]">
          <div className="px-4 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <FileCode className="w-4 h-4 text-emerald-600 shrink-0" />
              <span className="text-sm font-semibold text-slate-900 truncate">
                Project Source ({files.length} files)
              </span>
            </div>
            {selectedFile && (
              <button
                type="button"
                onClick={() =>
                  setInput(
                    `Inspect ${selectedFile.path} for any bugs, missing Jetpack Compose best practices, or UI improvements.`
                  )
                }
                className="text-xs font-medium text-emerald-700 hover:text-emerald-800 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Inspect File with AI
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 flex-1 min-h-0">
            {/* File list */}
            <div className="sm:col-span-5 border-b sm:border-b-0 sm:border-r border-slate-200 overflow-y-auto p-2 space-y-0.5 max-h-48 sm:max-h-none">
              {files.map((f) => {
                const active = selectedFile?.path === f.path;
                const shortName = f.path.split('/').pop() || f.path;
                return (
                  <button
                    key={f.path}
                    type="button"
                    onClick={() => setSelectedFilePath(f.path)}
                    title={f.path}
                    className={`w-full text-left px-2.5 py-2 rounded-lg text-xs transition-colors cursor-pointer ${
                      active
                        ? 'bg-emerald-50 text-emerald-800 font-semibold'
                        : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                    }`}
                  >
                    <div className="truncate">{shortName}</div>
                    <div className="text-[10px] text-slate-400 truncate font-mono">{f.path}</div>
                  </button>
                );
              })}
            </div>

            {/* Code viewer */}
            <div className="sm:col-span-7 overflow-auto bg-slate-950 text-slate-100 p-3.5 text-xs font-mono leading-relaxed rounded-br-2xl">
              {selectedFile ? (
                <pre className="whitespace-pre-wrap break-words">{selectedFile.content}</pre>
              ) : (
                <div className="text-slate-400 flex items-center gap-2">
                  <History className="w-4 h-4" />
                  Select a file to inspect its source code.
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
