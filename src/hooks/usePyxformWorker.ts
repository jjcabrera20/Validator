import { useCallback, useEffect, useRef, useState } from 'react';
import { CompilationResult, EngineState } from '../types/xlsform';
import { parseDiagnosticString } from '../utils/diagnosticsParser';

interface PendingJob {
  id: string;
  fileName: string;
  fileSizeBytes: number;
  buffer: ArrayBuffer;
}

export function usePyxformWorker() {
  const workerRef = useRef<Worker | null>(null);
  const pendingJobRef = useRef<PendingJob | null>(null);
  const activeJobMetaRef = useRef<Map<string, { fileSizeBytes: number }>>(new Map());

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

  const bootWorker = useCallback(() => {
    if (workerRef.current) {
      workerRef.current.terminate();
      workerRef.current = null;
    }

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
        setEngineState({
          status: msg.stage,
          progress: msg.progress ?? 0,
          message: msg.message ?? '',
          pyxformVersion: msg.pyxformVersion,
        });

        if (msg.stage === 'ready' && pendingJobRef.current) {
          const queued = pendingJobRef.current;
          pendingJobRef.current = null;
          dispatchJob(queued);
        } else if (msg.stage === 'error') {
          setIsCompiling(false);
          pendingJobRef.current = null;
        }
      } else if (msg.type === 'COMPILE_RESULT') {
        const p = msg.payload;
        const meta = activeJobMetaRef.current.get(p.id);
        activeJobMetaRef.current.delete(p.id);

        const warnings = Array.isArray(p.warnings)
          ? p.warnings.map((w: string) => parseDiagnosticString(w, 'warning'))
          : [];

        const error = !p.success
          ? parseDiagnosticString(p.errorMessage || 'Failed to convert XLSForm.', 'error')
          : undefined;

        setResult({
          id: p.id,
          fileName: p.fileName || 'form.xlsx',
          fileSizeBytes: meta?.fileSizeBytes ?? 0,
          success: Boolean(p.success),
          durationMs: p.durationMs ?? 0,
          xml: p.xml,
          warnings,
          error,
          rawTraceback: p.traceback,
          surveyJson: p.surveyJson ?? null,
          sheetStats: Array.isArray(p.sheetStats) ? p.sheetStats : [],
          pyxformVersion: p.pyxformVersion,
        });
        setIsCompiling(false);
      }
    };

    worker.onerror = (err) => {
      setEngineState({
        status: 'error',
        progress: 0,
        message: err.message || 'Web Worker encountered an unexpected error.',
      });
      setIsCompiling(false);
    };

    worker.postMessage({ type: 'INIT' });
  }, [dispatchJob]);

  useEffect(() => {
    bootWorker();
    return () => {
      if (workerRef.current) {
        workerRef.current.terminate();
        workerRef.current = null;
      }
    };
  }, [bootWorker]);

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
          error: {
            severity: 'error',
            message: 'The WebAssembly pyxform runtime failed to initialize. Retry engine initialization and upload again.',
          },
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

  const resetResult = useCallback(() => {
    setResult(null);
  }, []);

  return {
    engineState,
    isCompiling,
    result,
    compileFile,
    compileBuffer,
    resetResult,
    retryInit: bootWorker,
  };
}
