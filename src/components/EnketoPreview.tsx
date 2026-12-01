import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Form } from 'enketo-core';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Code2,
  Loader2,
  RotateCcw,
} from 'lucide-react';
import { transformXForm, WorkerXsltFn } from '../utils/enketoTransform';
import '../styles/enketo-theme.scss';

interface EnketoPreviewProps {
  xml: string;
  fileName: string;
  transformXslt?: WorkerXsltFn;
}

export const EnketoPreview: React.FC<EnketoPreviewProps> = ({
  xml,
  fileName,
  transformXslt,
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const formInstanceRef = useRef<Form | null>(null);

  const [isLoading, setIsLoading] = useState(true);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [renderErrorDetail, setRenderErrorDetail] = useState<string | null>(null);
  const [showErrorDetail, setShowErrorDetail] = useState(false);
  const [loadWarnings, setLoadWarnings] = useState<string[]>([]);
  const [transformerVersion, setTransformerVersion] = useState<string>('');
  const [validationState, setValidationState] = useState<{
    checked: boolean;
    valid: boolean;
  } | null>(null);
  const [instanceXml, setInstanceXml] = useState<string | null>(null);
  const [mountKey, setMountKey] = useState(0);

  const cleanupFormInstance = useCallback(() => {
    const existing = formInstanceRef.current;
    formInstanceRef.current = null;
    if (existing) {
      try {
        existing.resetView();
      } catch {
        // Ignore cleanup errors if DOM was already cleared
      }
    }
    if (hostRef.current) {
      hostRef.current.innerHTML = '';
    }
  }, []);

  const mountWebForm = useCallback(
    async (isCancelled: () => boolean) => {
      const container = hostRef.current;
      if (!container || !xml) return;

      setIsLoading(true);
      setRenderError(null);
      setRenderErrorDetail(null);
      setShowErrorDetail(false);
      setLoadWarnings([]);
      setValidationState(null);
      setInstanceXml(null);
      cleanupFormInstance();

      try {
        const transformed = await transformXForm(xml, transformXslt);

        if (isCancelled() || !hostRef.current) return;

        setTransformerVersion(transformed.transformerVersion || '');

        hostRef.current.innerHTML = `
          <div class="main">
            <article class="paper">
              <header class="form-header clearfix">
                <span class="form-language-selector hide"><span>Language</span></span>
                <nav class="pages-toc hide" role="navigation">
                  <label for="toc-toggle"></label>
                  <input type="checkbox" id="toc-toggle" class="ignore" value="show" />
                  <ul class="pages-toc__list"></ul>
                  <div class="pages-toc__overlay"></div>
                </nav>
              </header>
              <div class="enketo-form-slot"></div>
              <section class="form-footer">
                <a href="#" class="btn btn-default previous-page disabled">Back</a>
                <a href="#" class="btn btn-primary next-page disabled">Next</a>
              </section>
            </article>
          </div>
        `;

        const slot = hostRef.current.querySelector('.enketo-form-slot');
        if (!slot) {
          throw new Error('Failed to create WebForms container.');
        }
        slot.innerHTML = transformed.form;

        const formEl = slot.querySelector('form') as HTMLFormElement | null;
        if (!formEl) {
          throw new Error('WebForms transformer did not produce a valid <form> element.');
        }

        const webForm = new Form(formEl, {
          modelStr: transformed.model,
        });

        const loadErrors = webForm.init() || [];
        if (isCancelled()) {
          try {
            webForm.resetView();
          } catch {
            // Ignore
          }
          return;
        }

        formInstanceRef.current = webForm;

        if (loadErrors.length > 0) {
          setLoadWarnings(loadErrors);
        }
      } catch (err) {
        if (isCancelled()) return;
        console.error('WebForms Preview Error:', err);
        const message =
          err instanceof Error ? err.message : 'Unable to transform and render XForm in WebForms.';
        setRenderError(message);
        if (err instanceof Error && err.stack) {
          setRenderErrorDetail(err.stack);
        }
      } finally {
        if (!isCancelled()) {
          setIsLoading(false);
        }
      }
    },
    [xml, transformXslt, cleanupFormInstance]
  );

  useEffect(() => {
    let cancelled = false;
    mountWebForm(() => cancelled);
    return () => {
      cancelled = true;
      cleanupFormInstance();
    };
  }, [mountWebForm, mountKey, cleanupFormInstance]);

  const handleValidate = async () => {
    const form = formInstanceRef.current;
    if (!form) return;
    const valid = await form.validate();
    setValidationState({ checked: true, valid });
    if (instanceXml !== null) {
      setInstanceXml(form.model.getStr());
    }
  };

  const handleToggleInstanceXml = () => {
    const form = formInstanceRef.current;
    if (!form) return;
    if (instanceXml !== null) {
      setInstanceXml(null);
    } else {
      setInstanceXml(form.model.getStr());
    }
  };

  const handleReset = () => {
    setMountKey((k) => k + 1);
  };

  return (
    <div className="space-y-4">
      {/* WebForms Preview Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-[#001C5A] truncate">
            WebForms Preview · {fileName}
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Interactive client-side WebForms preview
            {transformerVersion ? ` · v${transformerVersion}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleToggleInstanceXml}
            disabled={isLoading || Boolean(renderError)}
            className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 ${
              instanceXml !== null
                ? 'border-[#1D6FD6] bg-blue-50 text-[#001C5A]'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
            }`}
          >
            <Code2 className="h-3.5 w-3.5" />
            Instance XML
          </button>

          <button
            type="button"
            onClick={handleReset}
            disabled={isLoading}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </button>

          <button
            type="button"
            onClick={handleValidate}
            disabled={isLoading || Boolean(renderError)}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#1D6FD6] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#155BB5] transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            Validate Form
          </button>
        </div>
      </div>

      {validationState && (
        <div
          className={`flex items-center gap-2.5 rounded-lg border px-4 py-3 text-sm ${
            validationState.valid
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-rose-200 bg-rose-50 text-rose-900'
          }`}
        >
          {validationState.valid ? (
            <>
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
              <span>WebForms validation passed — all required fields and constraints are satisfied.</span>
            </>
          ) : (
            <>
              <AlertCircle className="h-4 w-4 text-rose-600 shrink-0" />
              <span>WebForms found validation errors. Check the highlighted questions below.</span>
            </>
          )}
        </div>
      )}

      {loadWarnings.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900 space-y-1">
          <p className="font-semibold">WebForms Initialization Notices:</p>
          <ul className="list-disc pl-4 space-y-0.5">
            {loadWarnings.map((w, idx) => (
              <li key={idx}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      {isLoading && (
        <div className="flex items-center justify-center gap-2.5 rounded-lg border border-slate-200 bg-white py-12 text-sm text-slate-600">
          <Loader2 className="h-4 w-4 animate-spin text-[#1D6FD6]" />
          <span>Transforming XForm and initializing WebForms...</span>
        </div>
      )}

      {renderError && (
        <div className="flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">
          <AlertCircle className="h-4 w-4 text-rose-600 mt-0.5 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">WebForms Preview Error</p>
            <p className="mt-1 font-mono text-xs break-words">{renderError}</p>
            {renderErrorDetail && (
              <div className="mt-2.5">
                <button
                  type="button"
                  onClick={() => setShowErrorDetail((v) => !v)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-rose-800 hover:text-rose-950"
                >
                  {showErrorDetail ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  )}
                  {showErrorDetail ? 'Hide diagnostic details' : 'Show diagnostic details'}
                </button>
                {showErrorDetail && (
                  <pre className="mt-2 rounded border border-rose-200 bg-slate-900 p-3 font-mono text-[11px] text-rose-200 overflow-x-auto max-h-56 whitespace-pre-wrap break-all">
                    {renderErrorDetail}
                  </pre>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      <div className={`grid gap-6 ${instanceXml !== null ? 'lg:grid-cols-3' : 'grid-cols-1'}`}>
        <div className={instanceXml !== null ? 'lg:col-span-2' : ''}>
          <div
            ref={hostRef}
            className={`enketo-host ${isLoading || renderError ? 'hidden' : ''}`}
          />
        </div>

        {instanceXml !== null && (
          <div className="rounded-lg border border-slate-200 bg-slate-900 p-4 text-slate-100 self-start">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2.5 mb-3">
              <span className="text-xs font-medium text-slate-300">
                WebForms Model Instance XML
              </span>
              <button
                type="button"
                onClick={() => {
                  if (formInstanceRef.current) {
                    setInstanceXml(formInstanceRef.current.model.getStr());
                  }
                }}
                className="text-[11px] font-medium text-sky-400 hover:text-sky-300"
              >
                Refresh
              </button>
            </div>
            <pre className="font-mono text-xs leading-relaxed text-sky-300 overflow-x-auto max-h-[520px] whitespace-pre-wrap break-all">
              {instanceXml}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
};
