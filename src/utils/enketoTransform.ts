import {
  beginXsltCapture,
  beginXsltReplay,
  endXsltShim,
  getCapturedXsltInput,
  hasWorkingNativeXslt,
  XsltCaptureSentinel,
} from '../shims/xsltFallback';
import { sheets, transform } from 'enketo-transformer/web';

export type WorkerXsltFn = (
  xformXml: string,
  xslForm: string,
  xslModel: string
) => Promise<{ formHtml: string; modelXml: string }>;

export interface EnketoTransformOutput {
  form: string;
  model: string;
  languageMap: Record<string, string>;
  transformerVersion: string;
}

// Serialize fallback capture/replay runs so concurrent mounts never collide on the shim state.
let transformQueue: Promise<unknown> = Promise.resolve();

function runSerialized<T>(fn: () => Promise<T>): Promise<T> {
  const next = transformQueue.then(fn, fn);
  transformQueue = next.catch(() => {});
  return next;
}

export async function transformXForm(
  xml: string,
  workerXslt?: WorkerXsltFn
): Promise<EnketoTransformOutput> {
  if (hasWorkingNativeXslt) {
    try {
      return (await transform({ xform: xml, markdown: true })) as EnketoTransformOutput;
    } catch (err) {
      if (!workerXslt) {
        throw err;
      }
      // Fall through to Pyodide lxml XSLT if native browser XSLT fails on this form
    }
  }

  if (!workerXslt) {
    throw new Error(
      'Browser XSLTProcessor is not available and the WebAssembly XSLT engine is not ready.'
    );
  }

  return runSerialized(async () => {
    let preprocessedXformXml: string | null = null;

    beginXsltCapture();
    try {
      await transform({ xform: xml, markdown: true });
    } catch (err) {
      if (err instanceof XsltCaptureSentinel) {
        preprocessedXformXml = getCapturedXsltInput();
      } else {
        endXsltShim();
        throw err;
      }
    } finally {
      endXsltShim();
    }

    if (!preprocessedXformXml) {
      preprocessedXformXml = xml;
    }

    const { formHtml, modelXml } = await workerXslt(
      preprocessedXformXml,
      sheets.xslForm,
      sheets.xslModel
    );

    const parser = new DOMParser();
    const formDoc = parser.parseFromString(formHtml, 'text/html');
    const modelDoc = parser.parseFromString(modelXml, 'text/xml');

    const parserError = modelDoc.getElementsByTagName('parsererror')[0];
    if (parserError) {
      throw new Error(
        `Failed to parse transformed XForm model XML: ${parserError.textContent || 'Invalid XML'}`
      );
    }

    beginXsltReplay(formDoc, modelDoc);
    try {
      return (await transform({ xform: xml, markdown: true })) as EnketoTransformOutput;
    } finally {
      endXsltShim();
    }
  });
}
