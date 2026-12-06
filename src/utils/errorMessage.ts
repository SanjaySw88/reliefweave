/**
 * Safely converts any unknown error, API response payload, or thrown object into
 * a plain, human-readable string so React never receives a raw object child.
 */
const DEFAULT_FALLBACK = 'Something went wrong. Please try again.';

function isHtmlLike(value: string): boolean {
  const trimmed = value.trim().toLowerCase();
  return (
    trimmed.startsWith('<!doctype html') ||
    trimmed.startsWith('<html') ||
    (trimmed.startsWith('<') && trimmed.includes('</'))
  );
}

function cleanString(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  if (!trimmed || trimmed === '[object Object]' || isHtmlLike(trimmed)) {
    return null;
  }
  return trimmed;
}

function extractErrorMessage(err: unknown, seen: Set<unknown>): string | null {
  const directString = cleanString(err);
  if (directString) {
    return directString;
  }

  if (err === null || err === undefined || typeof err !== 'object') {
    return null;
  }

  if (seen.has(err)) {
    return null;
  }
  seen.add(err);

  if (err instanceof Error) {
    const errMsg = cleanString(err.message);
    if (errMsg) {
      return errMsg;
    }
  }

  const record = err as Record<string, unknown>;

  // Check nested `error` property first (e.g. { error: { code, message } } or { error: "..." })
  if ('error' in record && record.error !== undefined && record.error !== null) {
    const nestedError = extractErrorMessage(record.error, seen);
    if (nestedError) {
      return nestedError;
    }
  }

  // Check `message` property (may be a string or nested object)
  if ('message' in record && record.message !== undefined && record.message !== null) {
    const messageStr = cleanString(record.message);
    if (messageStr) {
      return messageStr;
    }
    const nestedMessage = extractErrorMessage(record.message, seen);
    if (nestedMessage) {
      return nestedMessage;
    }
  }

  // Common OAuth / API error fields
  const description =
    cleanString(record.error_description) ??
    cleanString(record.detail) ??
    cleanString(record.details) ??
    cleanString(record.reason);
  if (description) {
    return description;
  }

  // Fall back to `code` field if present on an object without a message
  if ('code' in record && record.code !== undefined && record.code !== null) {
    const codeStr = cleanString(record.code);
    if (codeStr) {
      return codeStr;
    }
    if (typeof record.code === 'number' && Number.isFinite(record.code)) {
      return String(record.code);
    }
  }

  return null;
}

export function toErrorMessage(err: unknown, fallback: string = DEFAULT_FALLBACK): string {
  const safeFallback = cleanString(fallback) ?? DEFAULT_FALLBACK;
  const extracted = extractErrorMessage(err, new Set<unknown>());
  return extracted ?? safeFallback;
}

/**
 * Ensures any API fieldErrors map only contains plain string values.
 */
export function sanitizeFieldErrors(raw: unknown): Record<string, string> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return undefined;
  }

  const sanitized: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (value === undefined || value === null) {
      continue;
    }
    sanitized[key] = toErrorMessage(value, 'Invalid value.');
  }

  return Object.keys(sanitized).length > 0 ? sanitized : undefined;
}
