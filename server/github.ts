import { sha256Hex } from './crypto.ts';

const GITHUB_API = 'https://api.github.com';

async function ghFetch<T>(pat: string, path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${GITHUB_API}${path}`, {
    ...init,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${pat}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'Utopian-AI-Studio',
      ...(init.headers || {}),
    },
  });

  if (!res.ok) {
    let message = `GitHub API error (${res.status})`;
    try {
      const errBody = (await res.json()) as { message?: string };
      if (errBody?.message) message = `${errBody.message} (HTTP ${res.status})`;
    } catch {
      // ignore parse failure
    }
    const err = new Error(message) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }

  if (res.status === 204) {
    return {} as T;
  }
  return (await res.json()) as T;
}

export interface GitHubUser {
  id: number;
  login: string;
  name: string | null;
  avatar_url: string;
}

export interface GitHubRepo {
  id: number;
  name: string;
  full_name: string;
  private: boolean;
  default_branch: string;
  html_url: string;
  updated_at: string;
  owner: { login: string; avatar_url: string };
}

export interface GitHubBranch {
  name: string;
  commit: { sha: string };
  protected: boolean;
}

export interface GitHubContentItem {
  name: string;
  path: string;
  type: 'file' | 'dir' | 'symlink' | 'submodule';
  size: number;
  sha: string;
}

export interface GitHubCommitItem {
  sha: string;
  html_url: string;
  commit: {
    message: string;
    author: { name: string; date: string };
  };
}

export interface GitHubWorkflowRun {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
  html_url: string;
  head_sha: string;
  head_branch: string;
  created_at: string;
  updated_at: string;
}

export interface GitHubArtifact {
  id: number;
  name: string;
  size_in_bytes: number;
  expired: boolean;
  created_at: string;
}

export async function verifyGitHubToken(pat: string): Promise<GitHubUser> {
  return ghFetch<GitHubUser>(pat, '/user');
}

export async function listUserRepos(pat: string): Promise<GitHubRepo[]> {
  return ghFetch<GitHubRepo[]>(pat, '/user/repos?per_page=100&sort=updated&affiliation=owner,collaborator');
}

export async function listRepoBranches(pat: string, owner: string, repo: string): Promise<GitHubBranch[]> {
  return ghFetch<GitHubBranch[]>(pat, `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/branches?per_page=100`);
}

export async function listRepoContents(
  pat: string,
  owner: string,
  repo: string,
  branch: string,
  subPath = ''
): Promise<GitHubContentItem[]> {
  const cleanPath = subPath.replace(/^\/+|\/+$/g, '');
  const encodedPath = cleanPath
    ? '/' + cleanPath.split('/').map((s) => encodeURIComponent(s)).join('/')
    : '';
  try {
    const data = await ghFetch<GitHubContentItem[] | GitHubContentItem>(
      pat,
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents${encodedPath}?ref=${encodeURIComponent(branch)}`
    );
    return Array.isArray(data) ? data : [data];
  } catch (err) {
    const status = (err as { status?: number }).status;
    if (status === 404) return [];
    throw err;
  }
}

export async function listRepoCommits(
  pat: string,
  owner: string,
  repo: string,
  branch: string
): Promise<GitHubCommitItem[]> {
  try {
    return await ghFetch<GitHubCommitItem[]>(
      pat,
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits?sha=${encodeURIComponent(branch)}&per_page=15`
    );
  } catch (err) {
    const status = (err as { status?: number }).status;
    if (status === 404 || status === 409) return [];
    throw err;
  }
}

export async function triggerWorkflowDispatch(
  pat: string,
  owner: string,
  repo: string,
  workflowFile: string,
  branch: string
): Promise<void> {
  await ghFetch(
    pat,
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/workflows/${encodeURIComponent(workflowFile)}/dispatches`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ref: branch }),
    }
  );
}

export async function listWorkflowRuns(
  pat: string,
  owner: string,
  repo: string,
  branch: string
): Promise<GitHubWorkflowRun[]> {
  try {
    const res = await ghFetch<{ workflow_runs: GitHubWorkflowRun[] }>(
      pat,
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/runs?branch=${encodeURIComponent(branch)}&per_page=10`
    );
    return res.workflow_runs || [];
  } catch (err) {
    const status = (err as { status?: number }).status;
    if (status === 404) return [];
    throw err;
  }
}

export async function listRunArtifacts(
  pat: string,
  owner: string,
  repo: string,
  runId: number
): Promise<GitHubArtifact[]> {
  try {
    const res = await ghFetch<{ artifacts: GitHubArtifact[] }>(
      pat,
      `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/runs/${runId}/artifacts`
    );
    return res.artifacts || [];
  } catch {
    return [];
  }
}

export async function downloadArtifactZip(
  pat: string,
  owner: string,
  repo: string,
  artifactId: number
): Promise<{ buffer: Buffer; filename: string }> {
  const res = await fetch(
    `${GITHUB_API}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/actions/artifacts/${artifactId}/zip`,
    {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${pat}`,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'Utopian-AI-Studio',
      },
      redirect: 'follow',
    }
  );
  if (!res.ok) {
    throw new Error(`Failed to download GitHub Actions artifact (${res.status}).`);
  }
  const arrayBuf = await res.arrayBuffer();
  return {
    buffer: Buffer.from(arrayBuf),
    filename: `artifact-${artifactId}.zip`,
  };
}

export interface PushSyncInput {
  pat: string;
  owner: string;
  repo: string;
  branch: string;
  commitMessage: string;
  upserts: { path: string; content: string }[];
  deletes: string[];
  allCurrentFiles: { path: string; content: string }[];
}

export interface PushSyncResult {
  commitSha: string;
  commitUrl: string;
  pushedFileHashes: Record<string, string>;
}

export async function pushIncrementalCommit(input: PushSyncInput): Promise<PushSyncResult> {
  const { pat, owner, repo, branch, commitMessage, upserts, deletes, allCurrentFiles } = input;
  const repoPath = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;

  let headSha: string | null = null;
  let baseTreeSha: string | null = null;

  try {
    const refData = await ghFetch<{ object: { sha: string } }>(
      pat,
      `${repoPath}/git/ref/heads/${encodeURIComponent(branch)}`
    );
    headSha = refData.object.sha;
    const commitData = await ghFetch<{ tree: { sha: string } }>(
      pat,
      `${repoPath}/git/commits/${headSha}`
    );
    baseTreeSha = commitData.tree.sha;
  } catch (err) {
    const status = (err as { status?: number }).status;
    if (status !== 404 && status !== 409) {
      throw err;
    }
    const initFile = upserts[0] || allCurrentFiles[0];
    if (!initFile) {
      throw new Error('Cannot initialize an empty repository with zero files.');
    }
    const initRes = await ghFetch<{ commit: { sha: string; html_url: string } }>(
      pat,
      `${repoPath}/contents/${initFile.path.split('/').map(encodeURIComponent).join('/')}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: `Initialize repository (${initFile.path})`,
          content: Buffer.from(initFile.content, 'utf8').toString('base64'),
          branch,
        }),
      }
    );
    headSha = initRes.commit.sha;
    const commitData = await ghFetch<{ tree: { sha: string } }>(
      pat,
      `${repoPath}/git/commits/${headSha}`
    );
    baseTreeSha = commitData.tree.sha;
  }

  const treeEntries: {
    path: string;
    mode: '100644' | '100755';
    type: 'blob';
    sha: string | null;
  }[] = [];

  for (const file of upserts) {
    const blob = await ghFetch<{ sha: string }>(pat, `${repoPath}/git/blobs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content: Buffer.from(file.content, 'utf8').toString('base64'),
        encoding: 'base64',
      }),
    });
    treeEntries.push({
      path: file.path,
      mode: file.path === 'gradlew' ? '100755' : '100644',
      type: 'blob',
      sha: blob.sha,
    });
  }

  for (const delPath of deletes) {
    treeEntries.push({
      path: delPath,
      mode: '100644',
      type: 'blob',
      sha: null,
    });
  }

  if (treeEntries.length === 0) {
    throw new Error('No approved changes selected to push.');
  }

  const newTree = await ghFetch<{ sha: string }>(pat, `${repoPath}/git/trees`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      base_tree: baseTreeSha,
      tree: treeEntries,
    }),
  });

  const newCommit = await ghFetch<{ sha: string; html_url: string }>(pat, `${repoPath}/git/commits`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: commitMessage,
      tree: newTree.sha,
      parents: headSha ? [headSha] : [],
    }),
  });

  await ghFetch(pat, `${repoPath}/git/refs/heads/${encodeURIComponent(branch)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      sha: newCommit.sha,
      force: false,
    }),
  });

  const pushedFileHashes: Record<string, string> = {};
  for (const f of allCurrentFiles) {
    pushedFileHashes[f.path] = sha256Hex(f.content);
  }

  return {
    commitSha: newCommit.sha,
    commitUrl: newCommit.html_url || `https://github.com/${owner}/${repo}/commit/${newCommit.sha}`,
    pushedFileHashes,
  };
}
