import type {
  CsvPreviewResponse,
  CsvValidationResponse,
  DatasetCatalogItem,
  DatasetPayload,
  DjangoBlueprintPayload,
  ModelId,
  ModelsPayload,
  PaginatedPredictions,
  PredictionRecord,
  PredictionResult,
  PublicUser,
} from './types';

let inMemoryAccessToken: string | null = null;
const DEFAULT_TIMEOUT_MS = 12_000;

export function setAccessToken(token: string | null): void {
  inMemoryAccessToken = token;
}

export function getAccessToken(): string | null {
  return inMemoryAccessToken;
}

export function createIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `idem-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  retryAfter?: number;
  isTimeout?: boolean;
  isNetwork?: boolean;

  constructor(
    message: string,
    status: number,
    meta?: { code?: string; retryAfter?: number; isTimeout?: boolean; isNetwork?: boolean },
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = meta?.code;
    this.retryAfter = meta?.retryAfter;
    this.isTimeout = meta?.isTimeout;
    this.isNetwork = meta?.isNetwork;
  }
}

async function requestJson<T>(
  url: string,
  options: RequestInit & { timeoutMs?: number; idempotencyKey?: string } = {},
): Promise<T> {
  const { timeoutMs = DEFAULT_TIMEOUT_MS, idempotencyKey, ...fetchOpts } = options;
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);

  const headers = new Headers(fetchOpts.headers);
  if (fetchOpts.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (inMemoryAccessToken) {
    headers.set('Authorization', `Bearer ${inMemoryAccessToken}`);
  }
  if (idempotencyKey) {
    headers.set('X-Idempotency-Key', idempotencyKey);
  }

  try {
    const res = await fetch(url, {
      ...fetchOpts,
      headers,
      signal: controller.signal,
    });
    const contentType = res.headers.get('content-type') || '';
    const data = contentType.includes('application/json') ? await res.json() : null;

    if (!res.ok) {
      const retryHeader = res.headers.get('Retry-After');
      const retryAfter =
        (data && typeof data === 'object' && 'retryAfter' in data && Number(data.retryAfter)) ||
        (retryHeader ? Number(retryHeader) : undefined);
      const message =
        data && typeof data === 'object' && 'error' in data && typeof data.error === 'string'
          ? data.error
          : `Unable to complete the request (${res.status}).`;
      const code =
        data && typeof data === 'object' && 'code' in data && typeof data.code === 'string'
          ? data.code
          : undefined;
      throw new ApiError(message, res.status, { code, retryAfter });
    }
    return data as T;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiError(
        'The request timed out before the server responded. Please check your connection and try again.',
        408,
        { isTimeout: true },
      );
    }
    throw new ApiError(
      'Unable to connect to the server. Check your internet connection and retry.',
      0,
      { isNetwork: true },
    );
  } finally {
    window.clearTimeout(timeoutId);
  }
}

export function postJsonWithProgress<T>(
  url: string,
  payload: unknown,
  onProgress: (percent: number, loadedBytes: number, totalBytes: number) => void,
  idempotencyKey?: string,
): { promise: Promise<T>; cancel: () => void } {
  const xhr = new XMLHttpRequest();
  const bodyStr = JSON.stringify(payload);

  const promise = new Promise<T>((resolve, reject) => {
    xhr.open('POST', url, true);
    xhr.timeout = 25_000;
    xhr.setRequestHeader('Content-Type', 'application/json');
    if (inMemoryAccessToken) {
      xhr.setRequestHeader('Authorization', `Bearer ${inMemoryAccessToken}`);
    }
    if (idempotencyKey) {
      xhr.setRequestHeader('X-Idempotency-Key', idempotencyKey);
    }

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && evt.total > 0) {
        onProgress(Math.min(100, Math.round((evt.loaded / evt.total) * 100)), evt.loaded, evt.total);
      }
    };

    xhr.onload = () => {
      let data: unknown = null;
      try {
        data = JSON.parse(xhr.responseText || '{}');
      } catch {
        data = null;
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(100, bodyStr.length, bodyStr.length);
        resolve(data as T);
      } else {
        const msg =
          data && typeof data === 'object' && 'error' in data && typeof (data as { error: unknown }).error === 'string'
            ? (data as { error: string }).error
            : `Upload failed (${xhr.status}).`;
        const code =
          data && typeof data === 'object' && 'code' in data && typeof (data as { code: unknown }).code === 'string'
            ? (data as { code: string }).code
            : undefined;
        reject(new ApiError(msg, xhr.status, { code }));
      }
    };

    xhr.onerror = () => {
      reject(new ApiError('Network error interrupted the upload.', 0, { isNetwork: true }));
    };
    xhr.ontimeout = () => {
      reject(new ApiError('The dataset upload timed out. Try a smaller CSV file.', 408, { isTimeout: true }));
    };
    xhr.onabort = () => {
      reject(new ApiError('Upload cancelled cleanly. No data was saved.', 0, { code: 'CANCELLED' }));
    };

    xhr.send(bodyStr);
  });

  return { promise, cancel: () => xhr.abort() };
}

export const api = {
  health: () => requestJson<{ status: string; timestamp: string }>('/api/health', { timeoutMs: 5000 }),

  fetchDatasets: () => requestJson<{ datasets: DatasetCatalogItem[] }>('/api/datasets'),

  fetchModels: (datasetId = 'builtin-iris') =>
    requestJson<ModelsPayload>(`/api/models?datasetId=${encodeURIComponent(datasetId)}`),

  fetchDataset: (datasetId = 'builtin-iris') =>
    requestJson<DatasetPayload>(`/api/dataset?datasetId=${encodeURIComponent(datasetId)}`),

  fetchDjangoBlueprint: () => requestJson<DjangoBlueprintPayload>('/api/django-blueprint'),

  previewCsv: (csvText: string, fileName: string) =>
    requestJson<CsvPreviewResponse>('/api/datasets/preview', {
      method: 'POST',
      body: JSON.stringify({ csvText, fileName }),
      timeoutMs: 15_000,
    }),

  validateCsv: (payload: { csvText: string; featureIndices: number[]; targetIndex: number }) =>
    requestJson<CsvValidationResponse>('/api/datasets/validate', {
      method: 'POST',
      body: JSON.stringify(payload),
      timeoutMs: 15_000,
    }),

  deleteDataset: (id: string) =>
    requestJson<{ ok: boolean; deletedId: string }>(`/api/datasets/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  register: (payload: {
    fullName: string;
    email: string;
    organization: string;
    password: string;
  }) =>
    requestJson<{ access: string; expiresIn: number; user: PublicUser }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  login: (payload: { email: string; password: string }) =>
    requestJson<{ access: string; expiresIn: number; user: PublicUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  logout: () =>
    requestJson<{ ok: boolean }>('/api/auth/logout', {
      method: 'POST',
    }),

  me: () => requestJson<{ user: PublicUser }>('/api/auth/me'),

  deleteAccount: (confirmEmail: string) =>
    requestJson<{ ok: boolean }>('/api/auth/me', {
      method: 'DELETE',
      body: JSON.stringify({ confirmEmail }),
    }),

  exportAccountJson: async () => {
    const headers = new Headers();
    if (inMemoryAccessToken) headers.set('Authorization', `Bearer ${inMemoryAccessToken}`);
    const res = await fetch('/api/account/export', { headers });
    if (!res.ok) throw new ApiError('Unable to export account data.', res.status);
    return res.blob();
  },

  predict: (payload: {
    datasetId: string;
    values: number[];
    modelId: ModelId;
    note?: string;
    save?: boolean;
    idempotencyKey?: string;
  }) => {
    const { idempotencyKey, ...rest } = payload;
    return requestJson<{ prediction: PredictionResult; savedRecord: PredictionRecord | null }>(
      '/api/predict',
      {
        method: 'POST',
        body: JSON.stringify(rest),
        idempotencyKey,
      },
    );
  },

  listPredictions: (filters?: {
    species?: string;
    model?: string;
    dataset?: string;
    search?: string;
    page?: number;
    pageSize?: number;
  }) => {
    const params = new URLSearchParams();
    if (filters?.species && filters.species !== 'all') params.set('species', filters.species);
    if (filters?.model && filters.model !== 'all') params.set('model', filters.model);
    if (filters?.dataset && filters.dataset !== 'all') params.set('dataset', filters.dataset);
    if (filters?.search?.trim()) params.set('search', filters.search.trim());
    if (filters?.page) params.set('page', String(filters.page));
    if (filters?.pageSize) params.set('pageSize', String(filters.pageSize));
    const qs = params.toString();
    return requestJson<PaginatedPredictions>(`/api/predictions${qs ? `?${qs}` : ''}`);
  },

  deletePrediction: (id: string) =>
    requestJson<{ ok: boolean; deletedId: string; recoverable: boolean }>(
      `/api/predictions/${encodeURIComponent(id)}`,
      { method: 'DELETE' },
    ),

  restorePrediction: (id: string) =>
    requestJson<{ ok: boolean; restoredRecord: PredictionRecord }>(
      `/api/predictions/${encodeURIComponent(id)}/restore`,
      { method: 'POST' },
    ),

  exportPredictionsCsv: async () => {
    const headers = new Headers();
    if (inMemoryAccessToken) headers.set('Authorization', `Bearer ${inMemoryAccessToken}`);
    const res = await fetch('/api/predictions/export', { headers });
    if (!res.ok) throw new ApiError('Unable to export CSV. Please sign in again.', res.status);
    return res.blob();
  },
};
