import React, { useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileSpreadsheet,
} from 'lucide-react';
import { CompilationResult, DiagnosticItem } from '../types/xlsform';

interface DiagnosticsPanelProps {
  result: CompilationResult;
  previewUrl: string | null;
  onDownloadXml: () => void;
}

export const DiagnosticsPanel: React.FC<DiagnosticsPanelProps> = ({
  result,
  previewUrl,
  onDownloadXml,
}) => {
  const [expandedTracebacks, setExpandedTracebacks] = useState<Record<string, boolean>>({});

  const toggleTraceback = (key: string) => {
    setExpandedTracebacks((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div className="space-y-6">
      {/* Outcome Banner */}
      {result.success ? (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-lg border border-emerald-200 bg-emerald-50/70 p-4">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="h-5 w-5 text-emerald-600 mt-0.5 shrink-0" />
            <div>
              <h3 className="text-sm font-semibold text-emerald-950">
                Valid XLSForm compiled to XForm XML
              </h3>
              <p className="text-xs text-emerald-800 mt-1">
                {result.warnings.length === 0
                  ? 'No pyxform syntax errors or warnings were reported.'
                  : `Compiled successfully with ${result.warnings.length} ${
                      result.warnings.length === 1 ? 'warning' : 'warnings'
                    }.`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {previewUrl && (
              <a
                href={previewUrl}
                target="_blank"
                rel="opener"
                className="inline-flex items-center gap-1.5 rounded-md border border-emerald-300 bg-white px-3 py-1.5 text-xs font-medium text-emerald-900 hover:bg-emerald-100/60 transition-colors whitespace-nowrap"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Preview in WebForms
              </a>
            )}
            <button
              type="button"
              onClick={onDownloadXml}
              className="rounded-md bg-[#001C5A] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#002880] transition-colors whitespace-nowrap"
            >
              Download XML
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-lg border border-rose-200 bg-rose-50/70 p-4">
            <AlertCircle className="h-5 w-5 text-rose-600 mt-0.5 shrink-0" />
            <div className="min-w-0 flex-1">
              <h3 className="text-sm font-semibold text-rose-950">
                XLSForm Compilation Failed
              </h3>
              <p className="text-xs text-rose-800 mt-1">
                {result.errors.length === 0
                  ? 'An unknown error occurred during pyxform compilation.'
                  : result.errors.length === 1
                    ? 'Found 1 error during compilation.'
                    : `Found ${result.errors.length} errors across the workbook.`}
                {result.errorsTruncated
                  ? ' Showing the first 20 errors — fix these and re-validate to check for more.'
                  : ''}
              </p>
            </div>
          </div>

          {result.errors.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-semibold text-[#001C5A]">
                  Compiler Errors ({result.errors.length}
                  {result.errorsTruncated ? '+' : ''})
                </h4>
                <span className="text-xs text-slate-500">
                  Ordered by sheet and row number
                </span>
              </div>

              <div className="divide-y divide-rose-200 rounded-lg border border-rose-200 bg-rose-50/40">
                {result.errors.map((err, idx) => {
                  const tbKey = `${result.id}:${idx}`;
                  const isTbOpen = Boolean(expandedTracebacks[tbKey]);
                  return (
                    <div key={tbKey} className="flex items-start gap-3 p-4">
                      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded bg-rose-100 font-mono text-[11px] font-semibold text-rose-800 tabular-nums">
                        {idx + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <DiagnosticLocationLine item={err} />
                        <p className="mt-1 font-mono text-xs text-rose-900 whitespace-pre-wrap break-words leading-relaxed bg-white/85 rounded border border-rose-200 p-3">
                          {err.message}
                        </p>

                        {err.hint && (
                          <p className="mt-2 text-xs text-rose-900">
                            <span className="font-semibold">How to fix:</span> {err.hint}
                          </p>
                        )}

                        {err.rawTraceback && (
                          <div className="mt-2.5">
                            <button
                              type="button"
                              onClick={() => toggleTraceback(tbKey)}
                              className="inline-flex items-center gap-1 text-xs font-medium text-rose-800 hover:text-rose-950"
                            >
                              {isTbOpen ? (
                                <ChevronDown className="h-3.5 w-3.5" />
                              ) : (
                                <ChevronRight className="h-3.5 w-3.5" />
                              )}
                              {isTbOpen ? 'Hide Python traceback' : 'Show Python traceback'}
                            </button>
                            {isTbOpen && (
                              <pre className="mt-2 rounded border border-rose-200 bg-slate-900 p-3 font-mono text-[11px] text-rose-200 overflow-x-auto max-h-60">
                                {err.rawTraceback}
                              </pre>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Warnings List */}
      {result.warnings.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-sm font-semibold text-[#001C5A]">
              Compiler Warnings ({result.warnings.length})
            </h4>
            <span className="text-xs text-slate-500">
              Non-fatal notices from pyxform
            </span>
          </div>
          <div className="divide-y divide-amber-200 rounded-lg border border-amber-200 bg-amber-50/50">
            {result.warnings.map((w, idx) => (
              <div key={idx} className="flex items-start gap-3 p-3.5">
                <AlertTriangle className="h-4 w-4 text-amber-600 mt-0.5 shrink-0" />
                <div className="min-w-0 flex-1">
                  <DiagnosticLocationLine item={w} />
                  <p className="text-xs text-amber-950 whitespace-pre-wrap break-words leading-relaxed">
                    {w.message}
                  </p>
                  {w.hint && (
                    <p className="mt-1.5 text-xs text-amber-800">
                      <span className="font-medium">Tip:</span> {w.hint}
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Workbook Sheet Summary */}
      {result.sheetStats.length > 0 && (
        <div className="space-y-2.5">
          <h4 className="text-sm font-semibold text-[#001C5A]">Workbook Sheets</h4>
          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Sheet Name</th>
                  <th className="px-4 py-2.5 font-medium text-right">Rows</th>
                  <th className="px-4 py-2.5 font-medium text-right">Columns</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {result.sheetStats.map((sheet) => (
                  <tr key={sheet.name} className="hover:bg-slate-50/70">
                    <td className="px-4 py-2.5 font-mono text-slate-800 flex items-center gap-2">
                      <FileSpreadsheet className="h-3.5 w-3.5 text-slate-400" />
                      {sheet.name}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                      {sheet.rows}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                      {sheet.columns}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

const DiagnosticLocationLine: React.FC<{ item: DiagnosticItem }> = ({ item }) => {
  if (!item.sheet && !item.row && !item.column) return null;

  const parts: string[] = [];
  if (item.sheet) parts.push(`Sheet: ${item.sheet}`);
  if (item.row !== undefined) parts.push(`Row: ${item.row}`);
  if (item.column) parts.push(`Column: ${item.column}`);

  return (
    <div className="mt-1 mb-1 flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-600">
      {parts.map((part, idx) => (
        <React.Fragment key={part}>
          {idx > 0 && <span aria-hidden="true">·</span>}
          <span className="font-medium">{part}</span>
        </React.Fragment>
      ))}
    </div>
  );
};
