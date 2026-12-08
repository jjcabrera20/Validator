import { DiagnosticItem } from '../types/xlsform';

const ODK_VALIDATE_URL = (import.meta.env.VITE_ODK_VALIDATE_URL || '')
  .trim()
  .replace(/\/+$/, '');

interface OdkValidateApiItem {
  message?: string;
  field?: string;
}

interface OdkValidateApiResponse {
  valid: boolean;
  errors?: OdkValidateApiItem[];
  warnings?: OdkValidateApiItem[];
  durationMs?: number;
  error?: string;
}

export function isOdkValidateConfigured(): boolean {
  return ODK_VALIDATE_URL.length > 0;
}

function toDiagnosticItem(
  item: OdkValidateApiItem,
  severity: 'error' | 'warning',
  fieldRowMap?: Record<string, number>
): DiagnosticItem {
  const field = typeof item.field === 'string' ? item.field.trim() : undefined;
  const row = field && fieldRowMap && typeof fieldRowMap[field] === 'number'
    ? fieldRowMap[field]
    : undefined;

  return {
    severity,
    message: item.message || 'ODK Validate reported an issue.',
    sheet: row !== undefined ? 'survey' : undefined,
    row,
    source: 'odk-validate',
  };
}

export async function runOdkValidate(
  xml: string,
  fieldRowMap?: Record<string, number>,
  signal?: AbortSignal
): Promise<{
  valid: boolean;
  errors: DiagnosticItem[];
  warnings: DiagnosticItem[];
  durationMs?: number;
}> {
  if (!ODK_VALIDATE_URL) {
    throw new Error('ODK Validate endpoint is not configured.');
  }

  const response = await fetch(`${ODK_VALIDATE_URL}/validate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ xml }),
    signal,
  });

  if (!response.ok) {
    let errDetail = `HTTP ${response.status}`;
    try {
      const errBody = (await response.json()) as { error?: string };
      if (errBody?.error) {
        errDetail = errBody.error;
      }
    } catch {
      // Ignore non-JSON error body
    }
    throw new Error(`ODK Validate service error (${errDetail}).`);
  }

  const data = (await response.json()) as OdkValidateApiResponse;
  const errors = Array.isArray(data.errors)
    ? data.errors.map((e) => toDiagnosticItem(e, 'error', fieldRowMap))
    : [];
  const warnings = Array.isArray(data.warnings)
    ? data.warnings.map((w) => toDiagnosticItem(w, 'warning', fieldRowMap))
    : [];

  return {
    valid: Boolean(data.valid) && errors.length === 0,
    errors,
    warnings,
    durationMs: data.durationMs,
  };
}
