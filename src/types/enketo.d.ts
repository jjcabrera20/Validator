declare module 'enketo-core' {
  export interface FormDataObj {
    modelStr: string;
    instanceStr?: string;
    external?: Array<{ id: string; xmlStr?: string }>;
    submitted?: boolean;
  }

  export interface FormOptions {
    language?: string;
    printRelevantOnly?: boolean;
  }

  export class Form {
    constructor(formEl: HTMLFormElement, data: FormDataObj, options?: FormOptions);
    init(): string[];
    validate(): Promise<boolean>;
    validateAll(): Promise<boolean>;
    resetView(): void;
    readonly languages: string[];
    readonly currentLanguage: string;
    model: {
      getStr(): string;
    };
    view: {
      html: HTMLFormElement;
    };
  }
}
