import { sanitizeFieldErrors, toErrorMessage } from '../utils/errorMessage';

export type ApiHttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface ApiRequestOptions {
  method?: ApiHttpMethod;
  accessToken?: string;
  body?: unknown;
  fallbackError?: string;
  headers?: Record<string, string>;
}

export interface ApiResult<T> {
  data: T | null;
  error: string | null;
  fieldErrors?: Record<string, string>;
  code?: string;
  status: number;
}

const DEFAULT_API_ERROR = 'The request could not be completed. Please try again.';
const DEFAULT_NETWORK_ERROR =
  'Unable to reach the server. Check your connection and try again.';

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code?: string;
  public readonly fieldErrors?: Record<string, string>;

  constructor(
    message: unknown,
    status: number,
    code?: string,
    fieldErrors?: Record<string, string>
  ) {
    super(toErrorMessage(message, DEFAULT_API_ERROR));
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.fieldErrors = fieldErrors;
  }
}

function extractErrorCode(payload: unknown): string | undefined {
  if (!payload || typeof payload !== 'object') {
    return undefined;
  }
  const record = payload as Record<string, unknown>;
  if (typeof record.code === 'string' && record.code.trim().length > 0) {
    return record.code.trim();
  }
  if (record.error && typeof record.error === 'object') {
    const nested = record.error as Record<string, unknown>;
    if (typeof nested.code === 'string' && nested.code.trim().length > 0) {
      return nested.code.trim();
    }
  }
  return undefined;
}

async function executeApiRequest<T>(
  url: string,
  options: ApiRequestOptions = {}
): Promise<{ data: T; status: number }> {
  const method = options.method ?? 'GET';
  const fallback = options.fallbackError ?? DEFAULT_API_ERROR;

  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...options.headers,
  };
  if (options.accessToken) {
    headers.Authorization = `Bearer ${options.accessToken}`;
  }
  if (options.body !== undefined && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch (err) {
    const message =
      err instanceof TypeError
        ? DEFAULT_NETWORK_ERROR
        : toErrorMessage(err, DEFAULT_NETWORK_ERROR);
    throw new ApiClientError(message, 0);
  }

  const rawText = await response.text().catch(() => '');
  let parsed: unknown = null;
  if (rawText.trim().length > 0) {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = null;
    }
  }

  if (!response.ok) {
    const errorSource = parsed !== null ? parsed : rawText;
    const message = toErrorMessage(errorSource, fallback);
    const code = extractErrorCode(parsed);
    const fieldErrors =
      parsed && typeof parsed === 'object'
        ? sanitizeFieldErrors((parsed as Record<string, unknown>).fieldErrors)
        : undefined;

    throw new ApiClientError(message, response.status, code, fieldErrors);
  }

  if (response.status === 204 || rawText.trim().length === 0) {
    return { data: {} as T, status: response.status };
  }

  if (parsed === null) {
    throw new ApiClientError(
      'The server returned an unexpected response. Please try again.',
      response.status
    );
  }

  return { data: parsed as T, status: response.status };
}

/**
 * Shared API request wrapper for all /api/... calls.
 * Always throws a real ApiClientError (Error subclass) with a plain string message,
 * never a raw object.
 */
export async function apiRequest<T>(
  url: string,
  options: ApiRequestOptions = {}
): Promise<T> {
  const { data } = await executeApiRequest<T>(url, options);
  return data;
}

/**
 * Non-throwing wrapper around apiRequest that returns a normalized ApiResult<T>
 * whose `error` property is strictly `string | null`.
 */
export async function safeApiRequest<T>(
  url: string,
  options: ApiRequestOptions = {}
): Promise<ApiResult<T>> {
  try {
    const { data, status } = await executeApiRequest<T>(url, options);
    return {
      data,
      error: null,
      status,
    };
  } catch (err) {
    if (err instanceof ApiClientError) {
      return {
        data: null,
        error: toErrorMessage(err.message, options.fallbackError ?? DEFAULT_API_ERROR),
        fieldErrors: err.fieldErrors,
        code: err.code,
        status: err.status,
      };
    }

    return {
      data: null,
      error: toErrorMessage(err, options.fallbackError ?? DEFAULT_NETWORK_ERROR),
      status: 0,
    };
  }
}
