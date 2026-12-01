import './shims/xsltFallback';
import { Form } from 'enketo-core';
import { hasWorkingNativeXslt } from './shims/xsltFallback';
import { transformXForm, WorkerXsltFn } from './utils/enketoTransform';
import { loadPreviewPayload, PreviewPayload } from './utils/previewStore';

function requestFromOpener(id: string, timeoutMs = 400): Promise<PreviewPayload | null> {
  if (typeof window === 'undefined' || !window.opener || window.opener.closed) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val: PreviewPayload | null) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('message', onMessage);
      clearTimeout(timer);
      resolve(val);
    };

    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (event.data?.type === 'PREVIEW_PAYLOAD' && event.data?.id === id) {
        finish(event.data.payload || null);
      }
    };

    const timer = setTimeout(() => finish(null), timeoutMs);
    window.addEventListener('message', onMessage);
    try {
      window.opener.postMessage(
        { type: 'REQUEST_PREVIEW_PAYLOAD', id },
        window.location.origin
      );
    } catch {
      finish(null);
    }
  });
}

function showError(title: string, detail?: string): void {
  document.body.innerHTML = '';
  const box = document.createElement('div');
  box.className = 'preview-status error';
  const heading = document.createElement('strong');
  heading.textContent = title;
  box.appendChild(heading);
  if (detail) {
    const p = document.createElement('p');
    p.style.marginTop = '8px';
    p.style.fontFamily = 'monospace';
    p.style.fontSize = '12px';
    p.style.whiteSpace = 'pre-wrap';
    p.textContent = detail;
    box.appendChild(p);
  }
  document.body.appendChild(box);
}

function updateLoadingText(text: string): void {
  const el = document.getElementById('preview-loading');
  if (el) {
    el.textContent = text;
  }
}

function createWorkerXslt(): WorkerXsltFn {
  return (xformXml: string, xslForm: string, xslModel: string) =>
    new Promise((resolve, reject) => {
      const worker = new Worker(`${import.meta.env.BASE_URL}pyxform-worker.js`);
      const id = `preview_xslt_${Date.now()}`;

      worker.onmessage = (event) => {
        const msg = event.data;
        if (!msg) return;

        if (msg.type === 'ENGINE_STATUS') {
          if (msg.stage === 'booting' && msg.message) {
            updateLoadingText(`Preparing WebAssembly XSLT engine: ${msg.message}`);
          } else if (msg.stage === 'ready') {
            worker.postMessage({
              type: 'XSLT_TRANSFORM',
              payload: { id, xformXml, xslForm, xslModel },
            });
          } else if (msg.stage === 'error') {
            worker.terminate();
            reject(new Error(msg.message || 'WebAssembly XSLT engine failed to initialize.'));
          }
        } else if (msg.type === 'XSLT_RESULT' && msg.payload?.id === id) {
          worker.terminate();
          if (msg.payload.success) {
            resolve({
              formHtml: msg.payload.formHtml,
              modelXml: msg.payload.modelXml,
            });
          } else {
            reject(new Error(msg.payload.errorMessage || 'XSLT transformation failed.'));
          }
        }
      };

      worker.onerror = (err) => {
        worker.terminate();
        reject(new Error(err.message || 'Web Worker error during XSLT transformation.'));
      };

      worker.postMessage({ type: 'INIT' });
    });
}

async function loadEnketoTheme(formHtml: string): Promise<void> {
  if (/\btheme-grid\b/.test(formHtml)) {
    await import('enketo-core/src/sass/grid/grid.scss');
    return;
  }
  if (/\btheme-plain\b/.test(formHtml)) {
    await import('enketo-core/src/sass/plain/plain.scss');
    return;
  }
  await import('enketo-core/src/sass/formhub/formhub.scss');
}

async function main(): Promise<void> {
  const params = new URLSearchParams(window.location.search);
  const id = params.get('id');

  if (!id) {
    showError(
      'No XLSForm preview specified.',
      'Open this page by clicking "Preview in WebForms" after compiling an XLSForm.'
    );
    return;
  }

  let payload = await loadPreviewPayload(id);
  if (!payload || (!payload.transformed && !hasWorkingNativeXslt)) {
    const openerPayload = await requestFromOpener(id, payload ? 150 : 600);
    if (openerPayload) {
      payload = openerPayload;
    }
  }
  if (!payload || !payload.xml) {
    showError(
      'Preview data not found or expired.',
      'Please return to the XLSForm Validator tab and compile your spreadsheet again.'
    );
    return;
  }

  document.title = `${payload.fileName} — WebForms Preview`;

  try {
    const transformed =
      payload.transformed ??
      (await transformXForm(
        payload.xml,
        hasWorkingNativeXslt ? undefined : createWorkerXslt()
      ));

    await loadEnketoTheme(transformed.form);

    // Mount Enketo Core's standard DOM shell directly onto document.body
    document.body.innerHTML = `
      <div class="main">
        <article class="paper">
          <header class="form-header clearfix">
            <img
              src="https://www.kobotoolbox.org/assets/images/common/kobotoolbox_logo_default_for-light-bg.svg"
              alt="KoboToolbox"
              style="height: 28px; width: auto; margin-right: auto;"
            />
            <span class="form-language-selector hide"><span>Choose Language</span></span>
            <nav class="pages-toc hide" role="navigation">
              <label for="toc-toggle"></label>
              <input type="checkbox" id="toc-toggle" class="ignore" value="show" />
              <ul class="pages-toc__list"></ul>
              <div class="pages-toc__overlay"></div>
            </nav>
          </header>
          <section class="form-footer">
            <a href="#" class="previous-page disabled" style="position: absolute; left: 10px; bottom: 40px">Back</a>
            <button id="validate-form" type="button" class="btn btn-primary" style="width: 200px; margin-left: calc(50% - 100px)">Validate</button>
            <a href="#" class="btn btn-primary next-page disabled" style="width: 200px; margin-left: calc(50% - 100px)">Next</a>
            <div class="form-footer__jump-nav" style="display: flex; flex-direction: row; margin-top: 20px">
              <a href="#" class="btn btn-default disabled first-page" style="flex: 1; border-radius: 0">Return to Beginning</a>
              <a href="#" class="btn btn-default disabled last-page" style="flex: 1; border-radius: 0">Go to End</a>
            </div>
          </section>
        </article>
      </div>
    `;

    const paper = document.querySelector('.paper');
    const footer = document.querySelector('.form-footer');
    if (!paper || !footer) {
      throw new Error('Failed to create Enketo form container.');
    }

    footer.insertAdjacentHTML('beforebegin', transformed.form);

    const formEl = paper.querySelector('form') as HTMLFormElement | null;
    if (!formEl) {
      throw new Error('Enketo transformer did not produce a valid <form> element.');
    }

    const form = new Form(formEl, {
      modelStr: transformed.model,
    });

    const loadErrors = form.init() || [];
    if (loadErrors.length > 0) {
      console.warn('Enketo initialization notices:', loadErrors);
    }

    const validateBtn = document.getElementById('validate-form');
    if (validateBtn) {
      validateBtn.addEventListener('click', async () => {
        const existingBanner = paper.querySelector('.preview-validation-banner');
        if (existingBanner) existingBanner.remove();

        const isValid = await form.validate();
        const banner = document.createElement('div');
        banner.className = `preview-validation-banner ${isValid ? 'valid' : 'invalid'}`;
        banner.textContent = isValid
          ? 'Form validation passed — all required fields and constraints are satisfied.'
          : 'Form contains errors. Please check the highlighted fields.';
        footer.insertAdjacentElement('beforebegin', banner);
      });
    }
  } catch (err) {
    console.error('WebForms Preview Error:', err);
    showError(
      'Unable to render form in Enketo.',
      err instanceof Error ? err.message : String(err)
    );
  }
}

void main();
