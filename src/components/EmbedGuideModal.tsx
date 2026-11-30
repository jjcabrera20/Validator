import React, { useState } from 'react';
import { Check, Copy, X } from 'lucide-react';

interface EmbedGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  embedMode: boolean;
  onToggleEmbedPreview: () => void;
}

export const EmbedGuideModal: React.FC<EmbedGuideModalProps> = ({
  isOpen,
  onClose,
  embedMode,
  onToggleEmbedPreview,
}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  if (!isOpen) return null;

  const baseUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}`
      : 'https://xlsform-validator.kobotoolbox.org/';
  const embedUrl = `${baseUrl}?embed=1`;

  const htmlSnippet = `<iframe
  id="kobo-xlsform-validator"
  src="${embedUrl}"
  title="KoboToolbox XLSForm Online Validator"
  style="width: 100%; min-height: 680px; border: 1px solid #E2E8F0; border-radius: 8px; background: #F8FAFC;"
  loading="lazy"
></iframe>
<script>
  window.addEventListener('message', function (event) {
    if (event.data && event.data.type === 'kobo-xlsform-resize') {
      var frame = document.getElementById('kobo-xlsform-validator');
      if (frame && typeof event.data.height === 'number') {
        frame.style.height = Math.max(640, event.data.height + 16) + 'px';
      }
    }
  });
</script>`;

  const sphinxSnippet = `.. raw:: html

   <iframe
     id="kobo-xlsform-validator"
     src="${embedUrl}"
     title="KoboToolbox XLSForm Online Validator"
     style="width: 100%; min-height: 680px; border: 1px solid #E2E8F0; border-radius: 8px;"
     loading="lazy"
   ></iframe>
   <script>
     window.addEventListener('message', function (event) {
       if (event.data && event.data.type === 'kobo-xlsform-resize') {
         var frame = document.getElementById('kobo-xlsform-validator');
         if (frame && typeof event.data.height === 'number') {
           frame.style.height = Math.max(640, event.data.height + 16) + 'px';
         }
       }
     });
   </script>`;

  const copyText = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="embed-guide-title"
    >
      <div className="w-full max-w-2xl rounded-lg border border-slate-200 bg-white shadow-xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 id="embed-guide-title" className="text-base font-semibold text-[#001C5A]">
              Deploy on KoboToolbox Support (support.kobotoolbox.org)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Zero-backend static bundle ready for Sphinx documentation articles
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close embed guide"
            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
          <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
            <div>
              <p className="text-sm font-medium text-slate-900">Test Compact Iframe Layout</p>
              <p className="text-xs text-slate-500">
                Append <code className="font-mono text-[#001C5A]">?embed=1</code> to hide outer page chrome inside articles.
              </p>
            </div>
            <button
              type="button"
              onClick={onToggleEmbedPreview}
              className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
            >
              {embedMode ? 'Switch to Standalone View' : 'Preview Embed Mode'}
            </button>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-[#001C5A]">
                1. Sphinx reStructuredText (for kobo-docs .rst files)
              </h3>
              <button
                type="button"
                onClick={() => copyText('sphinx', sphinxSnippet)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1D6FD6] hover:text-[#001C5A]"
              >
                {copiedId === 'sphinx' ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy RST
                  </>
                )}
              </button>
            </div>
            <pre className="rounded-md border border-slate-200 bg-slate-900 p-3.5 font-mono text-[11px] leading-relaxed text-slate-200 overflow-x-auto">
              {sphinxSnippet}
            </pre>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-[#001C5A]">
                2. Standard HTML Iframe + Auto-Resize Listener
              </h3>
              <button
                type="button"
                onClick={() => copyText('html', htmlSnippet)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1D6FD6] hover:text-[#001C5A]"
              >
                {copiedId === 'html' ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy HTML
                  </>
                )}
              </button>
            </div>
            <pre className="rounded-md border border-slate-200 bg-slate-900 p-3.5 font-mono text-[11px] leading-relaxed text-slate-200 overflow-x-auto">
              {htmlSnippet}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
};
