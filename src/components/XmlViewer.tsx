import React, { useMemo, useState } from 'react';
import { Check, Copy, Download, Search } from 'lucide-react';

interface XmlViewerProps {
  xml: string;
  fileName: string;
  onDownload: () => void;
}

export const XmlViewer: React.FC<XmlViewerProps> = ({ xml, fileName, onDownload }) => {
  const [copied, setCopied] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');

  const lines = useMemo(() => xml.split('\n'), [xml]);

  const matchingLineCount = useMemo(() => {
    if (!searchTerm.trim()) return 0;
    const q = searchTerm.toLowerCase();
    return lines.filter((line) => line.toLowerCase().includes(q)).length;
  }, [lines, searchTerm]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(xml);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback ignored if clipboard blocked
    }
  };

  const xmlFileName = fileName.replace(/\.(xlsx|xls)$/i, '') + '.xml';

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5">
        <div className="flex items-center gap-3 text-xs text-slate-600">
          <span className="font-mono font-medium text-[#001C5A]">{xmlFileName}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">{lines.length} lines</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">
            {(new Blob([xml]).size / 1024).toFixed(1)} KB
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Filter XML..."
              aria-label="Filter XML lines"
              className="w-40 rounded-md border border-slate-300 bg-white pl-8 pr-2.5 py-1.5 text-xs text-slate-800 focus:border-[#1D6FD6] focus:outline-none"
            />
          </div>
          {searchTerm.trim() && (
            <span className="font-mono text-[11px] text-slate-500 tabular-nums">
              {matchingLineCount} matches
            </span>
          )}

          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-600" />
                Copied
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                Copy XML
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onDownload}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#001C5A] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#002880] transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            Download XML
          </button>
        </div>
      </div>

      <div className="overflow-auto rounded-lg border border-slate-200 bg-[#0F172A] max-h-[540px]">
        <table className="w-full border-collapse font-mono text-xs leading-5">
          <tbody>
            {lines.map((line, idx) => {
              const isMatch =
                searchTerm.trim() !== '' &&
                line.toLowerCase().includes(searchTerm.toLowerCase());
              return (
                <tr
                  key={idx}
                  className={isMatch ? 'bg-sky-900/50' : 'hover:bg-slate-800/60'}
                >
                  <td className="select-none border-r border-slate-800 px-3 py-0.5 text-right text-slate-500 tabular-nums w-12">
                    {idx + 1}
                  </td>
                  <td className="px-4 py-0.5 text-slate-200 whitespace-pre">
                    {line || ' '}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
