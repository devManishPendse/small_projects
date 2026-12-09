interface RetryOptions {
  retries: number;
  delayMs: number;
}

// Fetch JSON, retrying with exponential backoff when the request fails
export async function fetchJson<T>(url: string, { retries, delayMs }: RetryOptions): Promise<T> {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()) as T;
    } catch (err) {
      if (attempt === retries) throw err;
      await new Promise((resolve) => setTimeout(resolve, delayMs * 2 ** attempt));
    }
  }
  throw new Error('unreachable');
}
