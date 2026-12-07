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
  hint?: string;
  rawTraceback?: string;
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
  sheetStats: SheetStat[];
  pyxformVersion?: string;
}
