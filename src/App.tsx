import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ExternalLink,
  FileSpreadsheet,
  Loader2,
  Upload,
} from 'lucide-react';
import { DiagnosticsPanel } from './components/DiagnosticsPanel';
import { usePyxformWorker } from './hooks/usePyxformWorker';
import { OdkValidateState } from './types/xlsform';
import { transformXForm } from './utils/enketoTransform';
import { isOdkValidateConfigured, runOdkValidate } from './utils/odkValidateClient';
import {
  buildPreviewUrl,
  getInMemoryPreviewPayload,
  getPreviewUrl,
  savePreviewPayloadSync,
  updatePreviewTransformed,
} from './utils/previewStore';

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

  const [embedMode] = useState<boolean>(() => {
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
  }, [result, embedMode]);

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [odkValidateState, setOdkValidateState] = useState<OdkValidateState | null>(null);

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

  // Persist form payload for new-window Enketo preview
  useEffect(() => {
    if (!result) {
      setPreviewUrl(null);
      return;
    }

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

  // Run deep JavaRosa validation via ODK Validate microservice when configured
  useEffect(() => {
    if (!result || !result.success || !result.xml || !isOdkValidateConfigured()) {
      setOdkValidateState(null);
      return;
    }

    const controller = new AbortController();
    const currentId = result.id;

    setOdkValidateState({
      resultId: currentId,
      status: 'running',
      errors: [],
      warnings: [],
    });

    void runOdkValidate(result.xml, result.fieldRowMap, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        setOdkValidateState({
          resultId: currentId,
          status: res.valid ? 'passed' : 'failed',
          errors: res.errors,
          warnings: res.warnings,
          durationMs: res.durationMs,
        });
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setOdkValidateState({
          resultId: currentId,
          status: 'unavailable',
          errors: [],
          warnings: [],
          errorMessage: err instanceof Error ? err.message : 'Service unavailable',
        });
      });

    return () => {
      controller.abort();
    };
  }, [result?.id, result?.success, result?.xml, result?.fieldRowMap]);

  const activeOdkValidate =
    result && odkValidateState && odkValidateState.resultId === result.id
      ? odkValidateState
      : null;

  const displayResult = useMemo(() => {
    if (!result) return null;
    if (!activeOdkValidate) return result;

    const mergedErrors = [...result.errors, ...activeOdkValidate.errors];
    const mergedWarnings = [...result.warnings, ...activeOdkValidate.warnings];
    const effectiveSuccess =
      result.success && activeOdkValidate.status !== 'failed' && mergedErrors.length === 0;

    return {
      ...result,
      success: effectiveSuccess,
      errors: mergedErrors,
      warnings: mergedWarnings,
    };
  }, [result, activeOdkValidate]);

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
              <div className="space-y-1.5">
                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#001C5A] [text-wrap:balance]">
                  XLSForm validator
                </h1>
                <p className="text-sm text-slate-600">
                  New to building XLSForms?{' '}
                  <a
                    href="https://support.kobotoolbox.org/getting_started_xlsform.html"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-[#1D6FD6] hover:underline"
                  >
                    Read the KoboToolbox XLSForm guide
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </p>
              </div>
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
                      : 'Validating XLSForm with pyxform...'
                    : 'Drop an XLSForm (.xlsx or .xls) here'}
                </p>
                <p className="text-xs text-slate-500">
                  Checks your spreadsheet for errors and warnings, and lets you preview it as a web form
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

          {/* Validation Output Workspace */}
          {displayResult && (
            <div className="rounded-lg border border-slate-200 bg-white">
              {/* Metadata + Web Form Preview Action */}
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-200 px-5 py-4">
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 text-sm font-semibold text-[#001C5A]">
                    <span className="truncate">{displayResult.fileName}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span>
                      {activeOdkValidate?.status === 'running'
                        ? 'Running ODK Validate...'
                        : displayResult.success
                          ? 'Valid XLSForm'
                          : 'Validation Failed'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {displayResult.durationMs} ms
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {(displayResult.fileSizeBytes / 1024).toFixed(1)} KB
                    </span>
                    {!displayResult.success && displayResult.errors.length > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-rose-700 font-medium">
                          {displayResult.errors.length}{' '}
                          {displayResult.errors.length === 1 ? 'error' : 'errors'}
                          {displayResult.errorsTruncated ? ' (cap reached)' : ''}
                        </span>
                      </>
                    )}
                    {displayResult.warnings.length > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-amber-700 font-medium">
                          {displayResult.warnings.length}{' '}
                          {displayResult.warnings.length === 1 ? 'warning' : 'warnings'}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                {previewUrl ? (
                  <a
                    href={previewUrl}
                    target="_blank"
                    rel="opener"
                    onClick={() => {
                      if (displayResult.xml) {
                        savePreviewPayloadSync({
                          id: displayResult.id,
                          fileName: displayResult.fileName,
                          xml: displayResult.xml,
                          createdAt: Date.now(),
                        });
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-[#001C5A] hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 self-start md:self-auto"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Preview web form
                  </a>
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-400 cursor-not-allowed whitespace-nowrap shrink-0 self-start md:self-auto">
                    <ExternalLink className="h-3.5 w-3.5" />
                    Preview web form
                  </span>
                )}
              </div>

              <div className="p-5">
                <DiagnosticsPanel
                  result={displayResult}
                  previewUrl={previewUrl}
                  odkValidateState={activeOdkValidate}
                />
              </div>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
