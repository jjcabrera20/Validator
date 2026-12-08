import { useCallback, useEffect, useRef, useState } from 'react';
import { hasWorkingNativeXslt } from '../shims/xsltFallback';
import { CompilationResult, EngineState } from '../types/xlsform';
import { parseDiagnosticString } from '../utils/diagnosticsParser';

interface PendingJob {
  id: string;
  fileName: string;
  fileSizeBytes: number;
  buffer: ArrayBuffer;
}

interface PendingXsltRequest {
  resolve: (res: { formHtml: string; modelXml: string }) => void;
  reject: (err: Error) => void;
}

export function usePyxformWorker() {
  const workerRef = useRef<Worker | null>(null);
  const pendingJobRef = useRef<PendingJob | null>(null);
  const activeJobMetaRef = useRef<Map<string, { fileSizeBytes: number }>>(new Map());
  const xsltRequestsRef = useRef<Map<string, PendingXsltRequest>>(new Map());
  const readyWaitersRef = useRef<Array<{ resolve: () => void; reject: (err: Error) => void }>>([]);
  const engineStatusRef = useRef<EngineState['status']>('booting');

  const [engineState, setEngineState] = useState<EngineState>({
    status: 'booting',
    progress: 10,
    message: 'Starting XLSForm WebAssembly engine...',
  });
  const [isCompiling, setIsCompiling] = useState(false);
  const [result, setResult] = useState<CompilationResult | null>(null);

  const dispatchJob = useCallback((job: PendingJob) => {
    if (!workerRef.current) return;
    setIsCompiling(true);
    activeJobMetaRef.current.set(job.id, { fileSizeBytes: job.fileSizeBytes });
    const copyBuffer = job.buffer.slice(0);
    workerRef.current.postMessage(
      {
        type: 'COMPILE_XLS',
        payload: {
          id: job.id,
          fileName: job.fileName,
          buffer: copyBuffer,
        },
      },
      [copyBuffer]
    );
  }, []);

  const rejectPendingWaiters = useCallback((reason: string) => {
    const err = new Error(reason);
    readyWaitersRef.current.forEach((w) => w.reject(err));
    readyWaitersRef.current = [];
    xsltRequestsRef.current.forEach((req) => req.reject(err));
    xsltRequestsRef.current.clear();
  }, []);

  const bootWorker = useCallback(() => {
    if (workerRef.current) {
      workerRef.current.terminate();
      workerRef.current = null;
    }
    rejectPendingWaiters('XLSForm worker restarted.');

    engineStatusRef.current = 'booting';
    setEngineState({
      status: 'booting',
      progress: 10,
      message: 'Starting XLSForm WebAssembly engine...',
    });

    const workerUrl = `${import.meta.env.BASE_URL}pyxform-worker.js`;
    const worker = new Worker(workerUrl);
    workerRef.current = worker;

    worker.onmessage = (event) => {
      const msg = event.data;
      if (!msg) return;

      if (msg.type === 'ENGINE_STATUS') {
        engineStatusRef.current = msg.stage;
        setEngineState({
          status: msg.stage,
          progress: msg.progress ?? 0,
          message: msg.message ?? '',
          pyxformVersion: msg.pyxformVersion,
        });

        if (msg.stage === 'ready') {
          readyWaitersRef.current.forEach((w) => w.resolve());
          readyWaitersRef.current = [];

          if (!hasWorkingNativeXslt) {
            worker.postMessage({ type: 'PRELOAD_LXML' });
          }

          if (pendingJobRef.current) {
            const queued = pendingJobRef.current;
            pendingJobRef.current = null;
            dispatchJob(queued);
          }
        } else if (msg.stage === 'error') {
          setIsCompiling(false);
          pendingJobRef.current = null;
          rejectPendingWaiters(msg.message || 'WebAssembly runtime failed to initialize.');
        }
      } else if (msg.type === 'COMPILE_RESULT') {
        const p = msg.payload;
        const meta = activeJobMetaRef.current.get(p.id);
        activeJobMetaRef.current.delete(p.id);

        const warnings = Array.isArray(p.warnings)
          ? p.warnings.map((w: string) => parseDiagnosticString(w, 'warning'))
          : [];

        let errors = [];
        if (!p.success) {
          if (Array.isArray(p.errors) && p.errors.length > 0) {
            errors = p.errors.map(
              (err: {
                message?: string;
                sheet?: string;
                row?: number;
                column?: string;
                traceback?: string;
              }) =>
                parseDiagnosticString(
                  err.message || 'Failed to validate XLSForm.',
                  'error',
                  {
                    sheet: err.sheet ?? undefined,
                    row: typeof err.row === 'number' ? err.row : undefined,
                    column: err.column ?? undefined,
                    traceback: err.traceback ?? undefined,
                  }
                )
            );
          } else {
            errors = [
              parseDiagnosticString(p.errorMessage || 'Failed to validate XLSForm.', 'error', {
                traceback: p.traceback ?? undefined,
              }),
            ];
          }
        }

        setResult({
          id: p.id,
          fileName: p.fileName || 'form.xlsx',
          fileSizeBytes: meta?.fileSizeBytes ?? 0,
          success: Boolean(p.success),
          durationMs: p.durationMs ?? 0,
          xml: p.xml,
          warnings,
          errors,
          errorsTruncated: Boolean(p.errorsTruncated),
          fieldRowMap:
            p.fieldRowMap && typeof p.fieldRowMap === 'object' ? p.fieldRowMap : undefined,
          sheetStats: Array.isArray(p.sheetStats) ? p.sheetStats : [],
          pyxformVersion: p.pyxformVersion,
        });
        setIsCompiling(false);
      } else if (msg.type === 'XSLT_RESULT') {
        const p = msg.payload;
        const pending = xsltRequestsRef.current.get(p.id);
        if (!pending) return;
        xsltRequestsRef.current.delete(p.id);

        if (p.success) {
          pending.resolve({ formHtml: p.formHtml, modelXml: p.modelXml });
        } else {
          pending.reject(new Error(p.errorMessage || 'WebAssembly XSLT transformation failed.'));
        }
      }
    };

    worker.onerror = (err) => {
      engineStatusRef.current = 'error';
      const message = err.message || 'Web Worker encountered an unexpected error.';
      setEngineState({
        status: 'error',
        progress: 0,
        message,
      });
      setIsCompiling(false);
      rejectPendingWaiters(message);
    };

    worker.postMessage({ type: 'INIT' });
  }, [dispatchJob, rejectPendingWaiters]);

  useEffect(() => {
    bootWorker();
    return () => {
      rejectPendingWaiters('XLSForm worker unmounted.');
      if (workerRef.current) {
        workerRef.current.terminate();
        workerRef.current = null;
      }
    };
  }, [bootWorker, rejectPendingWaiters]);

  const compileBuffer = useCallback(
    (fileName: string, buffer: ArrayBuffer) => {
      const id = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const job: PendingJob = {
        id,
        fileName,
        fileSizeBytes: buffer.byteLength,
        buffer,
      };

      if (engineState.status === 'ready') {
        dispatchJob(job);
      } else if (engineState.status === 'booting') {
        pendingJobRef.current = job;
        setIsCompiling(true);
      } else {
        setResult({
          id,
          fileName,
          fileSizeBytes: buffer.byteLength,
          success: false,
          durationMs: 0,
          warnings: [],
          errors: [
            {
              severity: 'error',
              message:
                'The WebAssembly pyxform runtime failed to initialize. Retry engine initialization and upload again.',
            },
          ],
          sheetStats: [],
        });
      }
    },
    [dispatchJob, engineState.status]
  );

  const compileFile = useCallback(
    async (file: File) => {
      const buffer = await file.arrayBuffer();
      compileBuffer(file.name, buffer);
    },
    [compileBuffer]
  );

  const transformXslt = useCallback(
    async (xformXml: string, xslForm: string, xslModel: string) => {
      if (engineStatusRef.current === 'error') {
        throw new Error('WebAssembly runtime is unavailable for XSLT transformation.');
      }
      if (engineStatusRef.current === 'booting') {
        await new Promise<void>((resolve, reject) => {
          readyWaitersRef.current.push({ resolve, reject });
        });
      }
      if (!workerRef.current) {
        throw new Error('WebAssembly worker is not running.');
      }

      const id = `xslt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      return new Promise<{ formHtml: string; modelXml: string }>((resolve, reject) => {
        xsltRequestsRef.current.set(id, { resolve, reject });
        workerRef.current!.postMessage({
          type: 'XSLT_TRANSFORM',
          payload: { id, xformXml, xslForm, xslModel },
        });
      });
    },
    []
  );

  const resetResult = useCallback(() => {
    setResult(null);
  }, []);

  return {
    engineState,
    isCompiling,
    result,
    compileFile,
    transformXslt,
    resetResult,
  };
}
