import { DiagnosticItem } from '../types/xlsform';

function inferHint(message: string): string | undefined {
  const lower = message.toLowerCase();

  if (lower.includes('list name not in choices sheet') || lower.includes('choice list')) {
    return 'Check the "choices" sheet and confirm the list_name matches the name used after select_one or select_multiple.';
  }
  if (lower.includes('survey sheet') && lower.includes('missing')) {
    return 'Every XLSForm workbook must include a worksheet named "survey" (all lowercase).';
  }
  if (lower.includes('name') && lower.includes('invalid')) {
    return 'Question and choice names must start with a letter or underscore and contain only letters, digits, underscores, hyphens, or periods.';
  }
  if (
    lower.includes('unmatched') ||
    lower.includes('unclosed') ||
    lower.includes('mismatched') ||
    lower.includes('begin_group') ||
    lower.includes('end_group') ||
    lower.includes('begin_repeat') ||
    lower.includes('end_repeat')
  ) {
    return 'Verify that every begin_group / begin_repeat row has a corresponding end_group / end_repeat row in the same nesting order.';
  }
  if (lower.includes('could not evaluate') || lower.includes('xpath') || lower.includes('reference') || lower.includes('no field')) {
    return 'Check ${question_name} references in your relevant, constraint, or calculation columns for typos or missing variables.';
  }
  if (lower.includes('unknown question type') || lower.includes('type')) {
    return 'Confirm the question type spelling in the "type" column (for example: text, integer, select_one list_name, begin_group).';
  }
  if (lower.includes('duplicate')) {
    return 'Ensure every question name in the survey sheet is unique (or use allow_choice_duplicates in settings for choice lists).';
  }
  if (lower.includes('zip') || lower.includes('not a valid') || lower.includes('workbook')) {
    return 'Make sure the uploaded file is a standard .xlsx or .xls Excel spreadsheet rather than a renamed CSV or corrupted file.';
  }
  return undefined;
}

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
    hint: inferHint(cleanedMessage),
    rawTraceback: meta?.traceback,
  };
}
