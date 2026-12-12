export type WorkspaceTab = 'chat' | 'preview' | 'push' | 'update';
export type MainSection = 'workspace' | 'my-apps' | 'new-app' | 'settings';

export interface UserPreferences {
  aiModel: string;
  thinkingDepth: 'LOW' | 'MEDIUM' | 'HIGH';
  defaultMinSdk: number;
  defaultTargetSdk: number;
  autoBackupBeforeEdit: boolean;
  defaultPreviewDevice: 'compact' | 'standard' | 'tablet';
  notifyOnPush: boolean;
  notifyOnRelease: boolean;
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  preferences: UserPreferences;
}

export interface GitHubConnectionMeta {
  repoId: number;
  repoOwner: string;
  repoName: string;
  branch: string;
  lastCommitSha: string | null;
  lastSyncedAt: string | null;
}

export interface ProjectSummary {
  id: string;
  name: string;
  packageId: string;
  description: string;
  status: 'draft' | 'active' | 'synced' | 'release_ready';
  iconColor: string;
  iconLetter: string;
  versionName: string;
  versionCode: number;
  minSdk: number;
  targetSdk: number;
  hasUnsavedPreviewChanges: boolean;
  screens: string[];
  createdAt: string;
  updatedAt: string;
  lastPushedAt: string | null;
  latestReleaseVersion: string | null;
  githubConnection: GitHubConnectionMeta | null;
}

export interface ProjectFile {
  id: string;
  path: string;
  content: string;
  language: string;
  updated_at: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  model_used?: string | null;
  changed_files_json: string;
  snapshot_id?: string | null;
  created_at: string;
}

export interface SnapshotItem {
  id: string;
  label: string;
  trigger_type: string;
  metadata_json: string;
  created_at: string;
}

export interface SyncHistoryItem {
  id: string;
  repo_owner: string;
  repo_name: string;
  branch: string;
  commit_sha: string | null;
  commit_message: string;
  files_added: number;
  files_modified: number;
  files_deleted: number;
  status: 'success' | 'failed';
  error_message: string | null;
  created_at: string;
}

export interface ReleaseRecord {
  id: string;
  package_id: string;
  version_name: string;
  version_code: number;
  build_type: string;
  status: 'validated' | 'env_missing' | 'built' | 'submitted' | 'failed';
  diagnostics_json: string;
  error_log: string | null;
  artifact_name: string | null;
  play_track: string | null;
  play_edit_id: string | null;
  created_at: string;
}

export interface NotificationItem {
  id: string;
  project_id: string | null;
  type: 'success' | 'warning' | 'error' | 'info';
  title: string;
  message: string;
  is_read: number;
  created_at: string;
}

export interface PendingOperation {
  action: 'upsert' | 'delete';
  path: string;
  content?: string;
  reason: string;
}

export interface GitHubAccountInfo {
  github_username: string;
  github_name: string | null;
  github_avatar_url: string | null;
  connected_at: string;
}

export interface GitHubRepoItem {
  id: number;
  name: string;
  fullName: string;
  owner: string;
  private: boolean;
  defaultBranch: string;
  htmlUrl: string;
  updatedAt: string;
}

export interface GitHubDiffResponse {
  isFirstPush: boolean;
  added: { path: string; patch: string }[];
  modified: { path: string; patch: string }[];
  deleted: { path: string; patch: string }[];
  totalChanges: number;
}

export interface ValidationCheckItem {
  id: string;
  label: string;
  passed: boolean;
  detail: string;
}

export interface BuildArtifactItem {
  id: number;
  name: string;
  size_in_bytes: number;
  expired: boolean;
  archive_download_url?: string;
}

export interface BuildRunItem {
  id: string;
  project_id: string;
  repo_owner: string;
  repo_name: string;
  branch: string;
  github_run_id: number;
  html_url: string;
  status: string;
  conclusion: string | null;
  commit_sha: string | null;
  artifacts_json: string;
  created_at: string;
  updated_at: string;
}

export interface AndroidInspectionReport {
  packageId: string | null;
  namespace: string | null;
  versionName: string | null;
  versionCode: number | null;
  minSdk: number | null;
  targetSdk: number | null;
  compileSdk: number | null;
  minifyEnabled: boolean;
  shrinkResources: boolean;
  permissions: string[];
  hasGradleConfig: boolean;
  hasManifest: boolean;
  hasMainActivity: boolean;
  hasProguardRules: boolean;
  hasSigningConfig: boolean;
  signingKeyAlias: string | null;
  identityPreserved: boolean;
  versionCodeMonotonic: boolean;
  missingRequiredFiles: string[];
  validationChecks: ValidationCheckItem[];
  isBuildReady: boolean;
  errors: string[];
  warnings: string[];
  passedChecks: number;
  totalChecks: number;
  environment: {
    javaAvailable: boolean;
    gradleAvailable: boolean;
    keytoolAvailable: boolean;
    androidSdkConfigured: boolean;
    canCompileAabLocally: boolean;
  };
}

export interface UtopianValidationCheck {
  id: string;
  label: string;
  passed: boolean;
  detail: string;
}

export interface UtopianExportValidationReport {
  projectName: string;
  applicationId: string;
  versionName: string;
  versionCode: number;
  zipFilename: string;
  totalFilesIncluded: number;
  missingFiles: string[];
  excludedCategories: string[];
  checks: UtopianValidationCheck[];
  passedChecks: number;
  totalChecks: number;
  androidValidationStatus: 'verified' | 'incomplete';
  githubActionsStatus: 'configured' | 'incomplete';
  sourceStructureVerified: boolean;
  localGradleBinaryCompiled: boolean;
  localEnvironmentLimitation: string;
  buildReadinessStatus: string;
  isReadyForExport: boolean;
}

export interface UtopianZipExportResult {
  exportId: string;
  projectName: string;
  zipFilename: string;
  zipSizeBytes: number;
  totalFilesIncluded: number;
  validation: UtopianExportValidationReport;
  downloadUrl: string;
}

