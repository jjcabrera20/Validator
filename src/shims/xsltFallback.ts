/**
 * Fallback XSLTProcessor shim for browsers where native window.XSLTProcessor
 * has been removed or disabled (e.g., Chrome 158+ deprecation/removal of libxslt).
 *
 * Must be imported BEFORE `enketo-transformer/web` so its top-level capture
 * `const XSLTProcessor = globalThis.XSLTProcessor` binds to this wrapper.
 */

export class XsltCaptureSentinel extends Error {
  constructor() {
    super('XSLT capture pass complete');
    this.name = 'XsltCaptureSentinel';
  }
}

type XsltShimMode =
  | { kind: 'idle' }
  | { kind: 'capture'; capturedXml: string | null }
  | { kind: 'replay'; formDoc: Document; modelDoc: Document };

const NativeXSLTProcessor = globalThis.XSLTProcessor;

function testNativeXslt(): boolean {
  if (typeof NativeXSLTProcessor !== 'function' || typeof DOMParser !== 'function') {
    return false;
  }
  try {
    const parser = new DOMParser();
    const xsl = parser.parseFromString(
      '<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform" xmlns:exsl="http://exslt.org/common"><xsl:template match="/"><ok v="{function-available(\'exsl:node-set\')}"/></xsl:template></xsl:stylesheet>',
      'text/xml'
    );
    const xml = parser.parseFromString('<root/>', 'text/xml');
    const proc = new NativeXSLTProcessor();
    proc.importStylesheet(xsl);
    const out = proc.transformToDocument(xml);
    return out?.documentElement?.getAttribute('v') === 'true';
  } catch {
    return false;
  }
}

export const hasWorkingNativeXslt = testNativeXslt();

let activeMode: XsltShimMode = { kind: 'idle' };

export function beginXsltCapture(): void {
  activeMode = { kind: 'capture', capturedXml: null };
}

export function getCapturedXsltInput(): string | null {
  return activeMode.kind === 'capture' ? activeMode.capturedXml : null;
}

export function beginXsltReplay(formDoc: Document, modelDoc: Document): void {
  activeMode = { kind: 'replay', formDoc, modelDoc };
}

export function endXsltShim(): void {
  activeMode = { kind: 'idle' };
}

function isModelStylesheet(xslDoc: Node | null): boolean {
  if (!xslDoc) return false;
  const doc = xslDoc as Document;
  const outputEl = doc.getElementsByTagNameNS
    ? doc.getElementsByTagNameNS('http://www.w3.org/1999/XSL/Transform', 'output')[0]
    : null;
  if (outputEl && outputEl.getAttribute('method') === 'xml') {
    return true;
  }
  try {
    const serialized = new XMLSerializer().serializeToString(xslDoc);
    return serialized.includes('include-namespace-declarations');
  } catch {
    return false;
  }
}

class SmartXSLTProcessor {
  private nativeProc: XSLTProcessor | null = null;
  private stylesheet: Node | null = null;
  private params: Map<string, unknown> = new Map();

  constructor() {
    if (activeMode.kind === 'idle' && hasWorkingNativeXslt && typeof NativeXSLTProcessor === 'function') {
      this.nativeProc = new NativeXSLTProcessor();
    }
  }

  importStylesheet(style: Node): void {
    this.stylesheet = style;
    if (this.nativeProc) {
      this.nativeProc.importStylesheet(style);
    }
  }

  setParameter(namespaceURI: string | null, localName: string, value: unknown): void {
    this.params.set(localName, value);
    if (this.nativeProc) {
      this.nativeProc.setParameter(namespaceURI ?? '', localName, value);
    }
  }

  getParameter(namespaceURI: string | null, localName: string): unknown {
    if (this.nativeProc) {
      return this.nativeProc.getParameter(namespaceURI ?? '', localName);
    }
    return this.params.get(localName) ?? null;
  }

  removeParameter(namespaceURI: string | null, localName: string): void {
    this.params.delete(localName);
    if (this.nativeProc) {
      this.nativeProc.removeParameter(namespaceURI ?? '', localName);
    }
  }

  clearParameters(): void {
    this.params.clear();
    if (this.nativeProc) {
      this.nativeProc.clearParameters();
    }
  }

  reset(): void {
    this.stylesheet = null;
    this.params.clear();
    if (this.nativeProc) {
      this.nativeProc.reset();
    }
  }

  transformToDocument(source: Node): Document {
    if (activeMode.kind === 'capture') {
      activeMode.capturedXml = new XMLSerializer().serializeToString(source);
      throw new XsltCaptureSentinel();
    }

    if (activeMode.kind === 'replay') {
      return isModelStylesheet(this.stylesheet) ? activeMode.modelDoc : activeMode.formDoc;
    }

    if (this.nativeProc) {
      return this.nativeProc.transformToDocument(source);
    }

    throw new Error(
      'Native browser XSLTProcessor is unavailable. Use the WebAssembly XSLT fallback.'
    );
  }

  transformToFragment(source: Node, output: Document): DocumentFragment {
    if (this.nativeProc) {
      return this.nativeProc.transformToFragment(source, output);
    }
    const doc = this.transformToDocument(source);
    const frag = output.createDocumentFragment();
    if (doc?.documentElement) {
      frag.appendChild(output.importNode(doc.documentElement, true));
    }
    return frag;
  }
}

(globalThis as unknown as { XSLTProcessor: typeof SmartXSLTProcessor }).XSLTProcessor =
  SmartXSLTProcessor;
