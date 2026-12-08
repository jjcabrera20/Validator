export type EngineStatus = 'booting' | 'ready' | 'error';

export interface EngineState {
  status: EngineStatus;
  progress: number;
  message: string;
  pyxformVersion?: string;
}

export interface DiagnosticItem {
  severity: 'error' | 'warning';
  message: string;
  sheet?: string;
  row?: number;
  column?: string;
  rawTraceback?: string;
  source?: 'pyxform' | 'odk-validate';
}

export interface SheetStat {
  name: string;
  rows: number;
  columns: number;
}

export interface CompilationResult {
  id: string;
  fileName: string;
  fileSizeBytes: number;
  success: boolean;
  durationMs: number;
  xml?: string;
  warnings: DiagnosticItem[];
  errors: DiagnosticItem[];
  errorsTruncated?: boolean;
  fieldRowMap?: Record<string, number>;
  sheetStats: SheetStat[];
  pyxformVersion?: string;
}

export interface OdkValidateState {
  resultId: string;
  status: 'idle' | 'running' | 'passed' | 'failed' | 'unavailable';
  errors: DiagnosticItem[];
  warnings: DiagnosticItem[];
  durationMs?: number;
  errorMessage?: string;
}
