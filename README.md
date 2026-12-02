# KoboToolbox XLSForm Online Validator & WebForms Preview

A zero-backend, client-side XLSForm validator, XForm XML converter, and interactive WebForms preview built for KoboToolbox Support (`support.kobotoolbox.org`) and standalone GitHub Pages hosting.

All spreadsheet parsing and XForm compilation run locally inside the user's browser via WebAssembly (`pyxform==3.0.0` on Pyodide) — spreadsheets are never uploaded to a server.

## Features

- **Browser-Based `pyxform` Compilation**: Compiles `.xlsx` and `.xls` workbooks (`survey`, `choices`, and `settings` sheets) using `pyxform==3.0.0` inside a dedicated Web Worker (`public/pyxform-worker.js`).
- **Diagnostics & Workbook Statistics**: Displays structured compiler errors, row/sheet/column hints, non-fatal warnings, Python tracebacks, and accurate workbook sheet counts (automatically skipping blank or whitespace-only rows and columns).
- **XForm XML Output**: Inspect syntax-highlighted XForm XML, copy it to the clipboard, or download the compiled `.xml` file.
- **Standalone WebForms Preview**: Launches **Preview in WebForms** in a new browser window/tab (`preview.html`) using Enketo's native rendering engine (`enketo-core` + `enketo-transformer`), automatically selecting the matching theme (`formhub`, `grid`, or `plain`) and supporting multi-page forms, languages, constraints, skip logic, and validation.
- **Cross-Browser XSLT Compatibility**: Includes an automatic WebAssembly `lxml` XSLT fallback (`src/shims/xsltFallback.ts`) for browsers where native `XSLTProcessor` is unavailable.
- **Embed-Ready Layout**: Supports `?embed=1` compact mode and `postMessage` auto-resizing for seamless embedding inside documentation pages.

---

## How to Use

1. **Open the Validator**: Visit the hosted validator page (or embedded widget).
2. **Upload an XLSForm**: Drag and drop an `.xlsx` or `.xls` file onto the dropzone, or click **Choose Spreadsheet** to browse your device.
   - If the WebAssembly runtime is still initializing on first load, the upload is queued automatically and compiles as soon as `pyxform 3.0.0` is ready.
3. **Review Diagnostics**:
   - **Errors**: If compilation fails, the **Diagnostics** tab highlights the error message, sheet/row/column location (when available), and an expandable Python traceback.
   - **Warnings & Sheet Stats**: When valid, review any non-fatal `pyxform` warnings and the non-empty row/column counts per sheet.
4. **Inspect or Download XML**: Switch to the **XForm XML** tab or click **Download XML** to save the converted XForm.
5. **Preview in WebForms**: Click **Preview in WebForms** (from either the success banner or the top tab bar) to launch the interactive form in a new browser window/tab. Click **Validate** at the bottom of the previewed form to test required fields and constraints.

---

## How to Embed

Append `?embed=1` to the deployed validator URL to hide the outer title, reference cards, and footer so only the validator workbench renders inside your page.

### 1. Standard HTML `<iframe>` + Auto-Resize Listener

Replace `https://<your-org>.github.io/Validator/` with your deployed URL:

```html
<iframe
  id="kobo-xlsform-validator"
  src="https://<your-org>.github.io/Validator/?embed=1"
  title="KoboToolbox XLSForm Validator"
  style="width: 100%; min-height: 680px; border: 1px solid #E2E8F0; border-radius: 8px; background: #F8FAFC;"
  loading="lazy"
></iframe>
<script>
  window.addEventListener('message', function (event) {
    if (event.data && event.data.type === 'kobo-xlsform-resize') {
      var frame = document.getElementById('kobo-xlsform-validator');
      if (frame && typeof event.data.height === 'number') {
        frame.style.height = Math.max(640, event.data.height + 16) + 'px';
      }
    }
  });
</script>
```

> **Note on `sandbox` attributes:** If your host page adds a `sandbox` attribute to the `<iframe>`, make sure to include `allow-scripts allow-same-origin allow-downloads allow-popups` so XML downloads and new-window WebForms previews work properly. Do not omit `allow-popups`, as **Preview in WebForms** opens `preview.html` in a new browser tab/window.

### 2. Sphinx reStructuredText (`.rst` for `support.kobotoolbox.org`)

Use a `.. raw:: html` directive in your Sphinx documentation file:

```rst
.. raw:: html

   <iframe
     id="kobo-xlsform-validator"
     src="https://<your-org>.github.io/Validator/?embed=1"
     title="KoboToolbox XLSForm Validator"
     style="width: 100%; min-height: 680px; border: 1px solid #E2E8F0; border-radius: 8px; background: #F8FAFC;"
     loading="lazy"
   ></iframe>
   <script>
     window.addEventListener('message', function (event) {
       if (event.data && event.data.type === 'kobo-xlsform-resize') {
         var frame = document.getElementById('kobo-xlsform-validator');
         if (frame && typeof event.data.height === 'number') {
           frame.style.height = Math.max(640, event.data.height + 16) + 'px';
         }
       }
     });
   </script>
```

### Embed Parameters & Events

| Mechanism | Purpose |
| --- | --- |
| `?embed=1` | Activates compact embed mode (hides hero heading, quick reference cards, and footer). |
| `postMessage` (`kobo-xlsform-resize`) | Emitted via `ResizeObserver` with `{ type: 'kobo-xlsform-resize', height: number }` whenever content height changes. |

---

## Development & Deployment

No backend server or `.env` configuration is required — all compilation, XSLT transformation, and form rendering happen entirely in the browser.

### Tech Stack

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS 4, Lucide Icons
- **XLSForm Compiler**: `pyxform==3.0.0` running on Pyodide inside `public/pyxform-worker.js`
- **Form Preview**: `enketo-core` + `enketo-transformer` (rendered in `preview.html`)

### Local Development

```bash
bun install
bun run dev
```

The development server runs at `http://localhost:3000/Validator/`.

### Scripts

```bash
bun run lint      # Type-check with TypeScript (tsc --noEmit)
bun run build     # Build production bundle into dist/ (dist/index.html & dist/preview.html)
bun run preview   # Preview the production build locally
bun run clean     # Remove dist/
```

`vite.config.ts` is configured with `base: '/Validator/'` and outputs both `dist/index.html` and `dist/preview.html` into `dist/`.

### GitHub Pages Deployment

Pushes to `main` (or manual `workflow_dispatch` triggers) run `.github/workflows/deploy.yml`, which executes:

1. `bun install --frozen-lockfile`
2. `bun run build`
3. Uploads and deploys `dist/` to GitHub Pages.

