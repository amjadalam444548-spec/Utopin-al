export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((init.headers as Record<string, string>) || {}),
  };

  const res = await fetch(path, { ...init, headers });
  const contentType = res.headers.get('content-type') || '';

  if (!res.ok) {
    let errorMessage = `Request failed (${res.status})`;
    if (contentType.includes('application/json')) {
      const errData = (await res.json()) as { error?: string };
      if (errData?.error) errorMessage = errData.error;
    } else {
      const txt = await res.text();
      if (txt) errorMessage = txt;
    }
    throw new Error(errorMessage);
  }

  if (contentType.includes('application/json')) {
    return (await res.json()) as T;
  }
  return {} as T;
}

export async function downloadProtectedFile(path: string, fallbackFilename: string): Promise<void> {
  const res = await fetch(path);
  if (!res.ok) {
    let msg = `Download failed (${res.status})`;
    try {
      const json = (await res.json()) as { error?: string };
      if (json.error) msg = json.error;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fallbackFilename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
