# KoboToolbox XLSForm Validator

A zero-backend, client-side XLSForm validator and interactive web form preview built for KoboToolbox Support (`support.kobotoolbox.org`) and standalone GitHub Pages hosting.

All spreadsheet parsing and validation run locally inside the user's browser via WebAssembly (`pyxform==3.0.0` on Pyodide) — spreadsheets are never uploaded to a server.

## Features

- **Browser-Based `pyxform` Validation**: Validates `.xlsx` and `.xls` workbooks (`survey`, `choices`, and `settings` sheets) using `pyxform==3.0.0` inside a dedicated Web Worker (`public/pyxform-worker.js`).
- **Deep Validation with ODK Validate (`getodk/validate`)**: Optionally forwards valid forms to the containerized JavaRosa validation service (`odk-validate-service/`, configured via `VITE_ODK_VALIDATE_URL`) for full ODK XForms and XPath compliance checks.
- **Recursive Multi-Error Diagnostics & Sheet Statistics**: Detects up to 20 errors across the workbook without stopping on the first failure, displays row/sheet/column locations, non-fatal warnings, Python tracebacks, and non-empty workbook sheet counts.
- **Standalone web form preview**: Launches **Preview web form** in a new browser window/tab (`preview.html`) using Enketo's native rendering engine (`enketo-core` + `enketo-transformer`), automatically selecting the matching theme (`formhub`, `grid`, or `plain`) and supporting multi-page forms, languages, constraints, skip logic, and validation.
- **Embed-Ready Layout**: Supports `?embed=1` compact mode and `postMessage` auto-resizing for seamless embedding inside documentation pages.

---

## How to Use

1. **Open the Validator**: Visit the hosted validator page (or embedded widget).
2. **Upload an XLSForm**: Drag and drop an `.xlsx` or `.xls` file onto the dropzone, or click **Choose Spreadsheet** to browse your device.
   - If the WebAssembly runtime is still initializing on first load, the upload is queued automatically and validates as soon as `pyxform 3.0.0` is ready.
3. **Review Diagnostics**:
   - **Errors**: If validation fails, the diagnostics panel lists all discovered errors (up to 20) ordered by sheet and row number, with an expandable Python traceback for each.
   - **Warnings & Sheet Stats**: Review any non-fatal `pyxform` warnings and the non-empty row/column counts per sheet.
4. **Preview web form**: Click **Preview web form** to launch the interactive form in a new browser window/tab. Click **Validate** at the bottom of the previewed form to test required fields and constraints.

For guidance on structuring and building XLSForms, see the [KoboToolbox XLSForm documentation](https://support.kobotoolbox.org/getting_started_xlsform.html).

---

## How to Embed

Append `?embed=1` to the deployed validator URL to hide the outer logo and title so only the validator workbench renders inside your page.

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

> **Note on `sandbox` attributes:** If your host page adds a `sandbox` attribute to the `<iframe>`, make sure to include `allow-scripts allow-same-origin allow-popups` so new-window web form previews work properly. Do not omit `allow-popups`, as **Preview web form** opens `preview.html` in a new browser tab/window.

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
| `?embed=1` | Activates compact embed mode (hides logo and heading). |
| `postMessage` (`kobo-xlsform-resize`) | Emitted via `ResizeObserver` with `{ type: 'kobo-xlsform-resize', height: number }` whenever content height changes. |

---

## Development & Deployment

Local `pyxform` validation and web form rendering run entirely in the browser. To also enable deep JavaRosa checks via `getodk/validate`, deploy `odk-validate-service/` and set `VITE_ODK_VALIDATE_URL`.

### Tech Stack

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS 4, Lucide Icons
- **XLSForm Validator**: `pyxform==3.0.0` running on Pyodide inside `public/pyxform-worker.js`
- **Deep Validator (Optional Service)**: `getodk/validate` (JavaRosa) wrapped in `odk-validate-service/`
- **Form Preview**: `enketo-core` + `enketo-transformer` (rendered in `preview.html`)

### Local Development

```bash
bun install
bun run dev
```

The development server runs at `http://localhost:3000/Validator/`.

To test deep ODK Validate checks locally:

```bash
docker build -t odk-validate-service ./odk-validate-service
docker run --rm -p 8080:8080 odk-validate-service
VITE_ODK_VALIDATE_URL=http://localhost:8080 bun run dev
```

### Scripts

```bash
bun run lint      # Type-check with TypeScript (tsc --noEmit)
bun run build     # Build production bundle into dist/ (dist/index.html & dist/preview.html)
bun run preview   # Preview the production build locally
bun run clean     # Remove dist/
```

`vite.config.ts` is configured with `base: '/Validator/'` and outputs both `dist/index.html` and `dist/preview.html` into `dist/`.

### GitHub Pages Deployment

1. Deploy `./odk-validate-service` (for example to Google Cloud Run; see `odk-validate-service/README.md`).
2. Add the service URL as a GitHub Actions repository variable named `VITE_ODK_VALIDATE_URL`.
3. Pushes to `main` (or manual `workflow_dispatch` triggers) run `.github/workflows/deploy.yml`, which builds `dist/` with `VITE_ODK_VALIDATE_URL` and deploys it to GitHub Pages.

