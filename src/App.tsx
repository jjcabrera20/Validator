import React, { useEffect, useRef, useState } from 'react';
import {
  Code2,
  ExternalLink,
  FileCheck2,
  FileSpreadsheet,
  Loader2,
  Upload,
} from 'lucide-react';
import { DiagnosticsPanel } from './components/DiagnosticsPanel';
import { EmbedGuideModal } from './components/EmbedGuideModal';
import { XmlViewer } from './components/XmlViewer';
import { usePyxformWorker } from './hooks/usePyxformWorker';
import { transformXForm } from './utils/enketoTransform';
import {
  buildPreviewUrl,
  getInMemoryPreviewPayload,
  getPreviewUrl,
  savePreviewPayloadSync,
  updatePreviewTransformed,
} from './utils/previewStore';

type WorkspaceTab = 'diagnostics' | 'xml';

export default function App() {
  const {
    engineState,
    isCompiling,
    result,
    compileFile,
    transformXslt,
    resetResult,
  } = usePyxformWorker();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);

  const [isDragging, setIsDragging] = useState(false);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('diagnostics');
  const [embedModalOpen, setEmbedModalOpen] = useState(false);

  const [embedMode, setEmbedMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    return params.get('embed') === '1';
  });

  // Notify parent iframe on height changes for seamless support.kobotoolbox.org embedding
  useEffect(() => {
    if (typeof window === 'undefined' || typeof ResizeObserver === 'undefined') return;
    const el = rootRef.current;
    if (!el) return;

    const sendHeight = () => {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage(
          { type: 'kobo-xlsform-resize', height: el.scrollHeight },
          '*'
        );
      }
    };

    sendHeight();
    const observer = new ResizeObserver(sendHeight);
    observer.observe(el);
    return () => observer.disconnect();
  }, [result, activeTab, embedMode]);

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  // Serve preview payloads to newly opened preview windows (same-origin)
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (event.data?.type === 'REQUEST_PREVIEW_PAYLOAD' && typeof event.data?.id === 'string') {
        const payload = getInMemoryPreviewPayload(event.data.id);
        if (payload && event.source && 'postMessage' in event.source) {
          (event.source as Window).postMessage(
            { type: 'PREVIEW_PAYLOAD', id: event.data.id, payload },
            window.location.origin
          );
        }
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  // Switch to Diagnostics tab and persist XForm for new-window Enketo preview
  useEffect(() => {
    if (!result) {
      setPreviewUrl(null);
      return;
    }
    setActiveTab('diagnostics');

    if (!result.success || !result.xml) {
      setPreviewUrl(null);
      return;
    }

    let cancelled = false;
    const payload = {
      id: result.id,
      fileName: result.fileName,
      xml: result.xml,
      createdAt: Date.now(),
    };
    savePreviewPayloadSync(payload);
    setPreviewUrl(getPreviewUrl(result.id));

    void buildPreviewUrl(payload).then((url) => {
      if (!cancelled) {
        setPreviewUrl(url);
      }
    });

    void transformXForm(result.xml, transformXslt)
      .then((transformed) => {
        if (!cancelled) {
          updatePreviewTransformed(result.id, transformed);
        }
      })
      .catch(() => {
        // Standalone preview window will retry transformation on load if needed
      });

    return () => {
      cancelled = true;
    };
  }, [result?.id, result?.success, result?.xml, result?.fileName, transformXslt]);

  const handleFileSelection = async (file: File | undefined | null) => {
    if (!file) return;
    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.xlsx') && !lower.endsWith('.xls')) {
      return;
    }
    await compileFile(file);
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    await handleFileSelection(file);
  };

  const handleDownloadXml = () => {
    if (!result?.xml) return;
    const xmlName = result.fileName.replace(/\.(xlsx|xls)$/i, '') + '.xml';
    const blob = new Blob([result.xml], { type: 'application/xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = xmlName;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div ref={rootRef} className="min-h-screen bg-[#F8FAFC] text-slate-800 flex flex-col">
      <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-8 space-y-10">
        {/* Hero & Upload Workbench */}
        <section id="validator" className="space-y-6">
          {!embedMode && (
            <div className="max-w-3xl space-y-4">
              <img
                src="https://www.kobotoolbox.org/assets/images/common/kobotoolbox_logo_default_for-light-bg.svg"
                alt="KoboToolbox"
                className="h-9 w-auto"
              />
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#001C5A] [text-wrap:balance]">
                Validate, Convert, and Preview XLSForms with WebForms
              </h1>
            </div>
          )}

          {/* Dropzone Card */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={`rounded-lg border-2 border-dashed p-8 text-center transition-colors ${
              isDragging
                ? 'border-[#1D6FD6] bg-blue-50/70'
                : 'border-slate-300 bg-white hover:border-slate-400'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls"
              className="sr-only"
              onChange={(e) => {
                handleFileSelection(e.target.files?.[0]);
                e.target.value = '';
              }}
            />

            <div className="mx-auto flex max-w-md flex-col items-center space-y-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-[#001C5A]">
                {isCompiling ? (
                  <Loader2 className="h-5 w-5 animate-spin text-[#1D6FD6]" />
                ) : (
                  <Upload className="h-5 w-5" />
                )}
              </div>

              <div className="space-y-1">
                <p className="text-sm font-semibold text-[#001C5A]">
                  {isCompiling
                    ? engineState.status === 'booting'
                      ? 'Queued — waiting for pyxform WebAssembly runtime...'
                      : 'Compiling XLSForm with pyxform...'
                    : 'Drop an XLSForm (.xlsx or .xls) here'}
                </p>
                <p className="text-xs text-slate-500">
                  Converts survey, choices, and settings sheets into XForm XML
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isCompiling}
                  className="inline-flex items-center gap-2 rounded-md bg-[#1D6FD6] px-4 py-2 text-xs font-medium text-white hover:bg-[#155BB5] disabled:opacity-60 transition-colors whitespace-nowrap"
                >
                  <FileSpreadsheet className="h-4 w-4" />
                  Choose Spreadsheet
                </button>
                {result && (
                  <button
                    type="button"
                    onClick={resetResult}
                    className="rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
                  >
                    Clear Result
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Compilation Output Workspace */}
          {result && (
            <div className="rounded-lg border border-slate-200 bg-white">
              {/* Metadata + Segmented Tab Strip */}
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-200 px-5 py-4">
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 text-sm font-semibold text-[#001C5A]">
                    <span className="truncate">{result.fileName}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span>
                      {result.success ? 'Valid XForm' : 'Compilation Failed'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {result.durationMs} ms
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {(result.fileSizeBytes / 1024).toFixed(1)} KB
                    </span>
                    {result.warnings.length > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-amber-700 font-medium">
                          {result.warnings.length}{' '}
                          {result.warnings.length === 1 ? 'warning' : 'warnings'}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                {/* Interactive Segmented Tabs */}
                <div
                  role="tablist"
                  aria-label="XLSForm output views"
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1 self-start md:self-auto"
                >
                  <button
                    role="tab"
                    type="button"
                    aria-selected={activeTab === 'diagnostics'}
                    onClick={() => setActiveTab('diagnostics')}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      activeTab === 'diagnostics'
                        ? 'bg-white text-[#001C5A] shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <FileCheck2 className="h-3.5 w-3.5" />
                    Diagnostics
                  </button>

                  {previewUrl ? (
                    <a
                      href={previewUrl}
                      target="_blank"
                      rel="opener"
                      onClick={() => {
                        if (result.xml) {
                          savePreviewPayloadSync({
                            id: result.id,
                            fileName: result.fileName,
                            xml: result.xml,
                            createdAt: Date.now(),
                          });
                        }
                      }}
                      className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium text-[#001C5A] hover:bg-white hover:shadow-sm transition-colors whitespace-nowrap shrink-0"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      Preview in WebForms
                    </a>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium text-slate-400 opacity-50 cursor-not-allowed whitespace-nowrap shrink-0">
                      <ExternalLink className="h-3.5 w-3.5" />
                      Preview in WebForms
                    </span>
                  )}

                  <button
                    role="tab"
                    type="button"
                    aria-selected={activeTab === 'xml'}
                    disabled={!result.success || !result.xml}
                    onClick={() => setActiveTab('xml')}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 disabled:cursor-not-allowed ${
                      activeTab === 'xml'
                        ? 'bg-white text-[#001C5A] shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Code2 className="h-3.5 w-3.5" />
                    XForm XML
                  </button>
                </div>
              </div>

              <div className="p-5">
                {activeTab === 'diagnostics' && (
                  <DiagnosticsPanel
                    result={result}
                    previewUrl={previewUrl}
                    onDownloadXml={handleDownloadXml}
                  />
                )}

                {activeTab === 'xml' && result.xml && (
                  <XmlViewer
                    xml={result.xml}
                    fileName={result.fileName}
                    onDownload={handleDownloadXml}
                  />
                )}
              </div>
            </div>
          )}
        </section>

        {/* XLSForm Quick Reference (Standalone Mode) */}
        {!embedMode && (
          <section id="guide" className="space-y-4">
            <div className="border-b border-slate-200 pb-3">
              <h2 className="text-lg font-semibold text-[#001C5A]">
                XLSForm Structure Quick Reference
              </h2>
            </div>

            <div className="grid gap-6 md:grid-cols-3 text-sm">
              <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-2">
                <h3 className="font-semibold text-[#001C5A]">1. survey sheet (Required)</h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Defines questions and form structure. Mandatory columns are{' '}
                  <code className="font-mono text-slate-800">type</code>,{' '}
                  <code className="font-mono text-slate-800">name</code>, and{' '}
                  <code className="font-mono text-slate-800">label</code>. Add{' '}
                  <code className="font-mono text-slate-800">relevant</code>,{' '}
                  <code className="font-mono text-slate-800">constraint</code>, and{' '}
                  <code className="font-mono text-slate-800">required</code> for logic.
                </p>
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-2">
                <h3 className="font-semibold text-[#001C5A]">2. choices sheet</h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Holds answer lists referenced by{' '}
                  <code className="font-mono text-slate-800">select_one</code> and{' '}
                  <code className="font-mono text-slate-800">select_multiple</code>. Requires{' '}
                  <code className="font-mono text-slate-800">list_name</code>,{' '}
                  <code className="font-mono text-slate-800">name</code>, and{' '}
                  <code className="font-mono text-slate-800">label</code> columns.
                </p>
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-2">
                <h3 className="font-semibold text-[#001C5A]">3. settings sheet (Optional)</h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Configures form metadata including{' '}
                  <code className="font-mono text-slate-800">form_title</code>,{' '}
                  <code className="font-mono text-slate-800">form_id</code>,{' '}
                  <code className="font-mono text-slate-800">version</code>,{' '}
                  <code className="font-mono text-slate-800">default_language</code>, and{' '}
                  <code className="font-mono text-slate-800">style</code>.
                </p>
              </div>
            </div>
          </section>
        )}
      </main>

      {!embedMode && (
        <footer className="border-t border-slate-200 bg-white">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-4 text-xs text-slate-500">
            <span>KoboToolbox Support XLSForm Utility · Client-side pyxform &amp; WebForms</span>
            <button
              type="button"
              onClick={() => setEmbedModalOpen(true)}
              className="font-medium text-[#1D6FD6] hover:underline"
            >
              Get Sphinx / iframe embed code
            </button>
          </div>
        </footer>
      )}

      <EmbedGuideModal
        isOpen={embedModalOpen}
        onClose={() => setEmbedModalOpen(false)}
        embedMode={embedMode}
        onToggleEmbedPreview={() => {
          setEmbedMode((v) => !v);
          setEmbedModalOpen(false);
        }}
      />
    </div>
  );
}
