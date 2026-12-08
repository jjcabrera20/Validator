import { DiagnosticItem } from '../types/xlsform';

export interface DiagnosticMetadata {
  sheet?: string;
  row?: number;
  column?: string;
  traceback?: string;
}

export function parseDiagnosticString(
  rawText: string,
  severity: 'error' | 'warning',
  meta?: DiagnosticMetadata
): DiagnosticItem {
  const trimmed = rawText.trim();

  // Common pyxform patterns:
  // "[row : 12] On the 'survey' sheet, the 'type' value is invalid..."
  // "XLSFormError: ... [row : 5]"
  const rowMatch = trimmed.match(/\[row\s*:\s*(\d+)\]/i) || trimmed.match(/\brow\s+(\d+)\b/i);
  const sheetMatch =
    trimmed.match(/on\s+the\s+['"]([^'"]+)['"]\s+sheet/i) ||
    trimmed.match(/sheet\s+['"]([^'"]+)['"]/i);
  const colMatch =
    trimmed.match(/the\s+['"]([^'"]+)['"]\s+(?:value|column)/i) ||
    trimmed.match(/column\s+['"]([^'"]+)['"]/i);

  const cleanedMessage = trimmed
    .replace(/^XLSFormError:\s*/i, '')
    .replace(/^PyXFormError:\s*/i, '')
    .trim();

  return {
    severity,
    message: cleanedMessage || 'Unknown XLSForm diagnostic message.',
    row: meta?.row ?? (rowMatch ? Number(rowMatch[1]) : undefined),
    sheet: meta?.sheet ?? (sheetMatch ? sheetMatch[1] : undefined),
    column: meta?.column ?? (colMatch ? colMatch[1] : undefined),
    rawTraceback: meta?.traceback,
  };
}
