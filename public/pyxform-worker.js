/* global importScripts, loadPyodide */

let pyodide = null;
let pyxformVersion = '';

function postStage(stage, progress, message, extra = {}) {
  self.postMessage({
    type: 'ENGINE_STATUS',
    stage,
    progress,
    message,
    ...extra,
  });
}

async function initEngine() {
  try {
    postStage('booting', 15, 'Loading Python WebAssembly runtime...');
    importScripts('https://cdn.jsdelivr.net/pyodide/v0.26.4/full/pyodide.js');

    pyodide = await loadPyodide({
      indexURL: 'https://cdn.jsdelivr.net/pyodide/v0.26.4/full/',
    });

    postStage('booting', 45, 'Initializing package manager...');
    await pyodide.loadPackage('micropip');
    const micropip = pyodide.pyimport('micropip');

    postStage('booting', 70, 'Installing pyxform, openpyxl, and xlrd...');
    await micropip.install(['openpyxl', 'xlrd', 'defusedxml', 'pyxform']);

    postStage('booting', 92, 'Preparing XLSForm compiler...');
    await pyodide.runPythonAsync(`
import json
import os
import traceback
import warnings as py_warnings
import pyxform
from pyxform import xls2json
from pyxform.xls2xform import xls2xform_convert

try:
    from pyxform.xls2xform import convert as modern_convert
except ImportError:
    modern_convert = None

def _inspect_sheets(input_path):
    sheets = []
    ext = os.path.splitext(input_path)[1].lower()
    try:
        if ext == '.xlsx':
            import openpyxl
            wb = openpyxl.load_workbook(input_path, read_only=True, data_only=True)
            for name in wb.sheetnames:
                ws = wb[name]
                rows = ws.max_row or 0
                cols = ws.max_column or 0
                sheets.append({"name": str(name), "rows": int(rows), "columns": int(cols)})
            wb.close()
        elif ext == '.xls':
            import xlrd
            wb = xlrd.open_workbook(input_path)
            for name in wb.sheet_names():
                ws = wb.sheet_by_name(name)
                sheets.append({"name": str(name), "rows": int(ws.nrows), "columns": int(ws.ncols)})
    except Exception:
        pass
    return sheets

def compile_xlsform_file(input_path, output_path):
    sheet_stats = _inspect_sheets(input_path)
    collected_warnings = []
    xml_output = ""
    survey_json = None

    try:
        with py_warnings.catch_warnings(record=True) as caught:
            py_warnings.simplefilter("always")
            if modern_convert is not None:
                res = modern_convert(xlsform=input_path, validate=False, pretty_print=True)
                xml_output = res.xform
                if getattr(res, "warnings", None):
                    collected_warnings.extend([str(w) for w in res.warnings])
            else:
                conv_warnings = xls2xform_convert(
                    xlsform_path=input_path,
                    xform_path=output_path,
                    validate=False,
                    pretty_print=True
                )
                if conv_warnings:
                    collected_warnings.extend([str(w) for w in conv_warnings])
                with open(output_path, "r", encoding="utf-8") as f:
                    xml_output = f.read()

            for w in caught:
                msg = str(w.message)
                if msg and msg not in collected_warnings:
                    collected_warnings.append(msg)

        # Deduplicate while preserving order
        seen = set()
        dedup_warnings = []
        for w in collected_warnings:
            if w not in seen:
                seen.add(w)
                dedup_warnings.append(w)

        # Parse normalized JSON structure for interactive preview
        try:
            json_warnings = []
            survey_json = xls2json.parse_file_to_json(input_path, warnings=json_warnings)
        except Exception:
            survey_json = None

        return json.dumps({
            "success": True,
            "xml": xml_output,
            "warnings": dedup_warnings,
            "surveyJson": survey_json,
            "sheetStats": sheet_stats,
            "pyxformVersion": getattr(pyxform, "__version__", "unknown"),
        })
    except Exception as exc:
        return json.dumps({
            "success": False,
            "errorMessage": str(exc),
            "traceback": traceback.format_exc(),
            "warnings": collected_warnings,
            "sheetStats": sheet_stats,
            "pyxformVersion": getattr(pyxform, "__version__", "unknown"),
        })
    finally:
        for p in (input_path, output_path):
            try:
                if os.path.exists(p):
                    os.remove(p)
            except Exception:
                pass
`);

    pyxformVersion = await pyodide.runPythonAsync('getattr(pyxform, "__version__", "unknown")');
    postStage('ready', 100, `pyxform ${pyxformVersion} ready in browser`, {
      pyxformVersion: String(pyxformVersion),
    });
  } catch (err) {
    postStage(
      'error',
      0,
      err && err.message ? err.message : 'Failed to initialize WebAssembly Python runtime.'
    );
  }
}

self.onmessage = async (event) => {
  const { type, payload } = event.data || {};
  if (type === 'INIT') {
    if (!pyodide) {
      await initEngine();
    }
    return;
  }

  if (type === 'COMPILE_XLS') {
    if (!pyodide) {
      self.postMessage({
        type: 'COMPILE_RESULT',
        payload: {
          id: payload.id,
          success: false,
          errorMessage: 'XLSForm engine is not initialized yet.',
          warnings: [],
          sheetStats: [],
        },
      });
      return;
    }

    const startTime = performance.now();
    const ext = payload.fileName && payload.fileName.toLowerCase().endsWith('.xls') ? '.xls' : '.xlsx';
    const inputPath = `/tmp/input_${payload.id}${ext}`;
    const outputPath = `/tmp/output_${payload.id}.xml`;

    try {
      const uint8 = new Uint8Array(payload.buffer);
      pyodide.FS.writeFile(inputPath, uint8);

      pyodide.globals.set('_input_path', inputPath);
      pyodide.globals.set('_output_path', outputPath);

      const rawJson = await pyodide.runPythonAsync(
        'compile_xlsform_file(_input_path, _output_path)'
      );
      const parsed = JSON.parse(rawJson);
      const durationMs = Math.round(performance.now() - startTime);

      self.postMessage({
        type: 'COMPILE_RESULT',
        payload: {
          id: payload.id,
          fileName: payload.fileName,
          durationMs,
          ...parsed,
        },
      });
    } catch (err) {
      const durationMs = Math.round(performance.now() - startTime);
      self.postMessage({
        type: 'COMPILE_RESULT',
        payload: {
          id: payload.id,
          fileName: payload.fileName,
          durationMs,
          success: false,
          errorMessage: err && err.message ? err.message : 'Unexpected compilation error.',
          warnings: [],
          sheetStats: [],
        },
      });
    }
  }
};
