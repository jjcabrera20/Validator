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
  raw?: string;
}

export interface SheetStat {
  name: string;
  rows: number;
  columns: number;
}

export interface ChoiceOption {
  name: string;
  label: string | Record<string, string>;
  filterValues?: Record<string, string>;
}

export interface XlsFormNode {
  type: string;
  name: string;
  label?: string | Record<string, string>;
  hint?: string | Record<string, string>;
  default?: string;
  appearance?: string;
  parameters?: Record<string, string>;
  bind?: {
    required?: string | boolean;
    relevant?: string;
    constraint?: string;
    calculate?: string;
    readonly?: string | boolean;
    'jr:constraintMsg'?: string | Record<string, string>;
    'jr:requiredMsg'?: string | Record<string, string>;
  };
  control?: {
    appearance?: string;
  };
  children?: XlsFormNode[];
  choices?: ChoiceOption[];
  list_name?: string;
}

export interface ParsedSurveyJson {
  name?: string;
  title?: string;
  id_string?: string;
  version?: string;
  default_language?: string;
  type?: string;
  children?: XlsFormNode[];
  choices?: Record<string, ChoiceOption[]>;
}

export interface CompilationResult {
  id: string;
  fileName: string;
  fileSizeBytes: number;
  success: boolean;
  durationMs: number;
  xml?: string;
  warnings: DiagnosticItem[];
  error?: DiagnosticItem;
  rawTraceback?: string;
  surveyJson?: ParsedSurveyJson | null;
  sheetStats: SheetStat[];
  pyxformVersion?: string;
}

export interface SampleFormSpec {
  id: string;
  title: string;
  fileName: string;
  description: string;
  highlights: string[];
  isErrorDemo?: boolean;
}
