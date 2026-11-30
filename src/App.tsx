import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Code2,
  Eye,
  FileCheck2,
  FileSpreadsheet,
  Loader2,
  RefreshCw,
  Upload,
} from 'lucide-react';
import { DiagnosticsPanel } from './components/DiagnosticsPanel';
import { EmbedGuideModal } from './components/EmbedGuideModal';
import { EnketoPreview } from './components/EnketoPreview';
import { XmlViewer } from './components/XmlViewer';
import { usePyxformWorker } from './hooks/usePyxformWorker';

type WorkspaceTab = 'diagnostics' | 'preview' | 'xml';

export default function App() {
  const {
    engineState,
    isCompiling,
    result,
    compileFile,
    resetResult,
    retryInit,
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

  // Switch to Diagnostics tab whenever a new compilation result arrives
  useEffect(() => {
    if (result) {
      setActiveTab('diagnostics');
    }
  }, [result?.id]);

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
      {/* Top Bar Contract (Standalone) vs Compact Embed Header */}
      {!embedMode ? (
        <header className="border-b border-slate-200 bg-white">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-8 px-6 py-4">
            <a
              href="#validator"
              className="text-lg font-bold tracking-tight text-[#001C5A] whitespace-nowrap shrink-0"
            >
              KoboToolbox XLSForm
            </a>

            <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
              <a
                href="#validator"
                className="hover:text-[#001C5A] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
              >
                Validator
              </a>
              <a
                href="#guide"
                className="hover:text-[#001C5A] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
              >
                XLSForm Guide
              </a>
              <button
                type="button"
                onClick={() => setEmbedModalOpen(true)}
                className="hover:text-[#001C5A] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
              >
                Embed Setup
              </button>
            </nav>

            <div className="flex items-center shrink-0">
              <button
                type="button"
                onClick={() => setEmbedModalOpen(true)}
                className="rounded-lg bg-[#001C5A] px-4 py-2 text-xs font-medium text-white hover:bg-[#002880] transition-colors whitespace-nowrap shrink-0"
              >
                Embed Snippet
              </button>
            </div>
          </div>
        </header>
      ) : (
        <div className="border-b border-slate-200 bg-white px-5 py-3 flex items-center justify-between gap-4">
          <span className="text-sm font-bold text-[#001C5A] whitespace-nowrap">
            KoboToolbox XLSForm Validator
          </span>
          <button
            type="button"
            onClick={() => setEmbedMode(false)}
            className="text-xs font-medium text-[#1D6FD6] hover:underline whitespace-nowrap shrink-0"
          >
            Exit Embed Preview
          </button>
        </div>
      )}

      <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-8 space-y-10">
        {/* Hero & Upload Workbench */}
        <section id="validator" className="space-y-6">
          {!embedMode && (
            <div className="max-w-3xl space-y-2">
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#001C5A] [text-wrap:balance]">
                Validate, Convert, and Preview XLSForms with Enketo
              </h1>
              <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
                Runs the official ODK and KoboToolbox <code className="font-mono text-xs text-[#001C5A]">pyxform</code> compiler locally via WebAssembly and renders your form directly in Enketo. Spreadsheets never leave your browser.
              </p>
            </div>
          )}

          {/* Engine Runtime Readiness Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3">
            <div className="flex items-center gap-3 text-xs text-slate-600">
              {engineState.status === 'booting' && (
                <>
                  <Loader2 className="h-4 w-4 animate-spin text-[#1D6FD6] shrink-0" />
                  <span className="font-medium text-slate-800">{engineState.message}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-slate-500">
                    {engineState.progress}%
                  </span>
                </>
              )}
              {engineState.status === 'ready' && (
                <>
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                  <span className="font-medium text-slate-800">
                    Browser compiler ready
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono text-slate-500">
                    pyxform {engineState.pyxformVersion || ''}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="text-slate-500">Enketo Core preview enabled</span>
                </>
              )}
              {engineState.status === 'error' && (
                <>
                  <AlertCircle className="h-4 w-4 text-rose-600 shrink-0" />
                  <span className="font-medium text-rose-800">{engineState.message}</span>
                </>
              )}
            </div>

            {engineState.status === 'error' && (
              <button
                type="button"
                onClick={retryInit}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Retry Engine
              </button>
            )}
          </div>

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
                  Converts survey, choices, and settings sheets into ODK XForm XML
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

                  <button
                    role="tab"
                    type="button"
                    aria-selected={activeTab === 'preview'}
                    disabled={!result.success || !result.xml}
                    onClick={() => setActiveTab('preview')}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 disabled:cursor-not-allowed ${
                      activeTab === 'preview'
                        ? 'bg-white text-[#001C5A] shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Eye className="h-3.5 w-3.5" />
                    Preview in Enketo
                  </button>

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
                    onOpenPreview={() => setActiveTab('preview')}
                    onDownloadXml={handleDownloadXml}
                  />
                )}

                {activeTab === 'preview' && result.xml && (
                  <EnketoPreview xml={result.xml} fileName={result.fileName} />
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
            <span>KoboToolbox Support XLSForm Utility · Client-side pyxform &amp; Enketo</span>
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
