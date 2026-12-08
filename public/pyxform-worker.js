/* global importScripts, loadPyodide */

let pyodide = null;
let pyxformVersion = '';
let lxmlReadyPromise = null;
let pythonQueue = Promise.resolve();

function runSerialized(fn) {
  const next = pythonQueue.then(fn, fn);
  pythonQueue = next.catch(() => {});
  return next;
}

function postStage(stage, progress, message, extra = {}) {
  self.postMessage({
    type: 'ENGINE_STATUS',
    stage,
    progress,
    message,
    ...extra,
  });
}

async function ensureLxml() {
  if (!pyodide) {
    throw new Error('WebAssembly runtime is not initialized yet.');
  }
  if (!lxmlReadyPromise) {
    lxmlReadyPromise = (async () => {
      await pyodide.loadPackage('lxml');
      await runSerialized(() =>
        pyodide.runPythonAsync(`
import json
import lxml.etree as ET

_cached_xsl_form = None
_cached_xsl_model = None

def transform_xslt_lxml(xform_xml, xsl_form_xml, xsl_model_xml):
    global _cached_xsl_form, _cached_xsl_model
    parser = ET.XMLParser(resolve_entities=False, huge_tree=True)
    if _cached_xsl_form is None:
        _cached_xsl_form = ET.XSLT(ET.fromstring(xsl_form_xml.encode('utf-8'), parser))
    if _cached_xsl_model is None:
        _cached_xsl_model = ET.XSLT(ET.fromstring(xsl_model_xml.encode('utf-8'), parser))

    xform_doc = ET.fromstring(xform_xml.encode('utf-8'), parser)
    form_res = _cached_xsl_form(xform_doc)
    model_res = _cached_xsl_model(xform_doc)

    return json.dumps({
        "formHtml": str(form_res),
        "modelXml": str(model_res),
    })
`)
      );
    })().catch((err) => {
      lxmlReadyPromise = null;
      throw err;
    });
  }
  return lxmlReadyPromise;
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

    postStage('booting', 70, 'Installing pyxform 3.0.0, openpyxl, and xlrd...');
    await micropip.install([
      'openpyxl==3.1.3',
      'xlrd==2.0.1',
      'defusedxml==0.7.1',
      'pyxform==3.0.0',
    ]);

    postStage('booting', 92, 'Preparing XLSForm compiler...');
    await pyodide.runPythonAsync(String.raw`
import copy
import json
import os
import re
import time
import traceback
import warnings as py_warnings
import pyxform
from pyxform import xls2json, xls2json_backends
from pyxform.builder import create_survey_element_from_dict
from pyxform.xls2xform import xls2xform_convert

try:
    from pyxform.xls2xform import convert as modern_convert
except ImportError:
    modern_convert = None

MAX_COLLECTED_ERRORS = 20
ERROR_SCAN_TIME_BUDGET_SEC = 8.0
_VALID_NAME_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_.-]*$")

def _is_nonempty_cell(val):
    if val is None:
        return False
    if isinstance(val, str):
        return bool(val.strip())
    return True

def _inspect_sheets(input_path):
    sheets = []
    ext = os.path.splitext(input_path)[1].lower()
    try:
        if ext == '.xlsx':
            import openpyxl
            wb = openpyxl.load_workbook(input_path, read_only=True, data_only=True)
            for name in wb.sheetnames:
                ws = wb[name]
                non_empty_rows = 0
                non_empty_cols = set()
                for row in ws.iter_rows(values_only=True):
                    row_has_data = False
                    for col_idx, val in enumerate(row):
                        if _is_nonempty_cell(val):
                            row_has_data = True
                            non_empty_cols.add(col_idx)
                    if row_has_data:
                        non_empty_rows += 1
                sheets.append({
                    "name": str(name),
                    "rows": int(non_empty_rows),
                    "columns": int(len(non_empty_cols)),
                })
            wb.close()
        elif ext == '.xls':
            import xlrd
            wb = xlrd.open_workbook(input_path)
            empty_ctypes = (xlrd.XL_CELL_EMPTY, xlrd.XL_CELL_BLANK)
            for name in wb.sheet_names():
                ws = wb.sheet_by_name(name)
                non_empty_rows = 0
                non_empty_cols = set()
                for r_idx in range(ws.nrows):
                    row_has_data = False
                    for c_idx in range(ws.ncols):
                        cell = ws.cell(r_idx, c_idx)
                        if cell.ctype not in empty_ctypes and _is_nonempty_cell(cell.value):
                            row_has_data = True
                            non_empty_cols.add(c_idx)
                    if row_has_data:
                        non_empty_rows += 1
                sheets.append({
                    "name": str(name),
                    "rows": int(non_empty_rows),
                    "columns": int(len(non_empty_cols)),
                })
    except Exception:
        pass
    return sheets

def _extract_sheet_row_numbers(input_path):
    row_map = {}
    ext = os.path.splitext(input_path)[1].lower()
    try:
        if ext == '.xlsx':
            import openpyxl
            wb = openpyxl.load_workbook(input_path, read_only=True, data_only=True)
            for name in wb.sheetnames:
                ws = wb[name]
                non_empty_rows = []
                for r_idx, row in enumerate(ws.iter_rows(values_only=True), start=1):
                    if any(_is_nonempty_cell(val) for val in row):
                        non_empty_rows.append(r_idx)
                row_map[str(name)] = non_empty_rows[1:] if len(non_empty_rows) > 1 else []
            wb.close()
        elif ext == '.xls':
            import xlrd
            wb = xlrd.open_workbook(input_path)
            empty_ctypes = (xlrd.XL_CELL_EMPTY, xlrd.XL_CELL_BLANK)
            for name in wb.sheet_names():
                ws = wb.sheet_by_name(name)
                non_empty_rows = []
                for r_idx in range(ws.nrows):
                    row_has_data = False
                    for c_idx in range(ws.ncols):
                        cell = ws.cell(r_idx, c_idx)
                        if cell.ctype not in empty_ctypes and _is_nonempty_cell(cell.value):
                            row_has_data = True
                            break
                    if row_has_data:
                        non_empty_rows.append(r_idx + 1)
                row_map[str(name)] = non_empty_rows[1:] if len(non_empty_rows) > 1 else []
    except Exception:
        pass
    return row_map

def _norm_type(val):
    return re.sub(r"\s+", "_", str(val or "").strip().lower())

def _is_valid_qname(name):
    return isinstance(name, str) and bool(_VALID_NAME_RE.match(name.strip()))

def _parse_exc_location(msg):
    row_match = re.search(r"\[row\s*:\s*(\d+)\]", msg, re.IGNORECASE) or re.search(r"\brow\s+(\d+)\b", msg, re.IGNORECASE)
    sheet_match = (
        re.search(r"on\s+the\s+['\"]([^'\"]+)['\"]\s+sheet", msg, re.IGNORECASE)
        or re.search(r"sheet\s+['\"]([^'\"]+)['\"]", msg, re.IGNORECASE)
    )
    col_match = (
        re.search(r"the\s+['\"]([^'\"]+)['\"]\s+(?:value|column)", msg, re.IGNORECASE)
        or re.search(r"column\s+['\"]([^'\"]+)['\"]", msg, re.IGNORECASE)
    )
    return (
        sheet_match.group(1) if sheet_match else None,
        int(row_match.group(1)) if row_match else None,
        col_match.group(1) if col_match else None,
    )

def _rewrite_row_in_message(msg, excel_row):
    if excel_row is None:
        return msg
    if re.search(r"\[row\s*:\s*\d+\]", msg, re.IGNORECASE):
        return re.sub(r"\[row\s*:\s*\d+\]", f"[row : {excel_row}]", msg, count=1, flags=re.IGNORECASE)
    return msg

def _run_pyxform_on_dict(wb_dict, form_name):
    local_warnings = []
    json_survey = xls2json.workbook_to_json(
        copy.deepcopy(wb_dict),
        form_name=form_name,
        warnings=local_warnings,
    )
    survey = create_survey_element_from_dict(json_survey)
    survey.to_xml(validate=False, pretty_print=True, warnings=local_warnings)

def _make_quarantined_survey_row(entry, safe_name, default_labels):
    t = _norm_type(entry["data"].get("type"))
    if t in ("begin_group", "begin_repeat"):
        qrow = {"type": t, "name": safe_name}
        for lk in default_labels:
            qrow[lk] = safe_name
        if not default_labels:
            qrow["label"] = safe_name
        return qrow
    if t in ("end_group", "end_repeat"):
        return {"type": t}
    qrow = {"type": "text", "name": safe_name}
    for lk in default_labels:
        qrow[lk] = safe_name
    if not default_labels:
        qrow["label"] = safe_name
    return qrow

def _make_quarantined_choice_row(entry, idx, default_labels):
    list_name = str(entry["data"].get("list_name", "") or "").strip()
    if not _is_valid_qname(list_name):
        return None
    qrow = {"list_name": list_name, "name": f"__q_choice_{entry['excel_row'] or idx}"}
    for lk in default_labels:
        qrow[lk] = "placeholder"
    if not default_labels:
        qrow["label"] = "placeholder"
    return qrow

def _find_label_keys(rows):
    keys = []
    seen = set()
    for r in rows:
        for k in r["data"].keys():
            if k == "label" or str(k).startswith("label::"):
                if k not in seen:
                    seen.add(k)
                    keys.append(k)
    return keys

def _build_survey_tree(entries):
    root = []
    stack = [root]
    open_blocks = []
    for idx, entry in enumerate(entries):
        t = _norm_type(entry["data"].get("type"))
        if t in ("begin_group", "begin_repeat"):
            node = {"kind": "block", "open_idx": idx, "close_idx": None, "children": []}
            stack[-1].append(node)
            stack.append(node["children"])
            open_blocks.append(node)
        elif t in ("end_group", "end_repeat"):
            if open_blocks:
                blk = open_blocks.pop()
                blk["close_idx"] = idx
                stack.pop()
        else:
            stack[-1].append({"kind": "leaf", "idx": idx})
    return root

def _collect_node_indices(nodes):
    indices = set()
    for node in nodes:
        if node["kind"] == "leaf":
            indices.add(node["idx"])
        else:
            indices.add(node["open_idx"])
            if node["close_idx"] is not None:
                indices.add(node["close_idx"])
            indices.update(_collect_node_indices(node["children"]))
    return indices

def _collect_all_xlsform_errors(input_path, initial_exc, initial_tb):
    start_time = time.monotonic()
    errors = []
    seen_keys = set()
    truncated = False

    def add_error(message, sheet=None, row=None, column=None, tb=None):
        nonlocal truncated
        if len(errors) >= MAX_COLLECTED_ERRORS:
            truncated = True
            return False
        clean_msg = _rewrite_row_in_message(str(message or "XLSForm compilation error."), row)
        parsed_sheet, parsed_row, parsed_col = _parse_exc_location(clean_msg)
        final_sheet = sheet or parsed_sheet
        final_row = row if row is not None else parsed_row
        final_col = column or parsed_col
        dedup_key = (str(final_sheet or ""), final_row if final_row is not None else -1, clean_msg)
        if dedup_key in seen_keys:
            return True
        seen_keys.add(dedup_key)
        errors.append({
            "message": clean_msg,
            "sheet": final_sheet,
            "row": final_row,
            "column": final_col,
            "traceback": tb,
        })
        if len(errors) >= MAX_COLLECTED_ERRORS:
            truncated = True
        return True

    def timed_out():
        nonlocal truncated
        if time.monotonic() - start_time >= ERROR_SCAN_TIME_BUDGET_SEC:
            truncated = True
            return True
        return False

    form_name = os.path.splitext(os.path.basename(input_path))[0] or "form"
    ext = os.path.splitext(input_path)[1].lower()

    try:
        if ext == ".xls":
            raw_wb = xls2json_backends.xls_to_dict(input_path)
        else:
            raw_wb = xls2json_backends.xlsx_to_dict(input_path)
    except Exception as backend_exc:
        add_error(str(backend_exc), tb=traceback.format_exc())
        return errors, truncated

    if "survey" not in raw_wb or not raw_wb.get("survey"):
        add_error(str(initial_exc), sheet="survey", tb=initial_tb)
        return errors, truncated

    excel_rows_by_sheet = _extract_sheet_row_numbers(input_path)

    def wrap_entries(sheet_name):
        rows = raw_wb.get(sheet_name) or []
        excel_rows = excel_rows_by_sheet.get(sheet_name) or []
        wrapped = []
        exact = len(rows) == len(excel_rows)
        for i, row_data in enumerate(rows):
            er = excel_rows[i] if exact else (excel_rows[i] if i < len(excel_rows) else i + 2)
            wrapped.append({
                "excel_row": er,
                "data": dict(row_data),
                "is_synthetic": False,
            })
        return wrapped

    raw_survey = wrap_entries("survey")
    raw_choices = wrap_entries("choices")
    raw_settings = wrap_entries("settings")

    survey_label_keys = _find_label_keys(raw_survey)
    choices_label_keys = _find_label_keys(raw_choices)

    # 1. Validate settings independently so bad settings don't hide survey/choices errors
    clean_settings_dicts = [copy.deepcopy(e["data"]) for e in raw_settings]
    if raw_settings:
        try:
            _run_pyxform_on_dict({
                "survey": [{"type": "text", "name": "__probe", "label": "probe"}],
                "choices": [],
                "settings": clean_settings_dicts,
            }, form_name)
        except Exception as set_exc:
            add_error(
                str(set_exc),
                sheet="settings",
                row=raw_settings[0]["excel_row"],
                tb=traceback.format_exc(),
            )
            clean_settings_dicts = []

    # 2. Structural group/repeat stack scan & repair on survey
    survey_entries = []
    stack = []
    for entry in raw_survey:
        t = _norm_type(entry["data"].get("type"))
        if t in ("begin_group", "begin_repeat"):
            kind = "group" if t == "begin_group" else "repeat"
            stack.append({
                "kind": kind,
                "excel_row": entry["excel_row"],
                "name": str(entry["data"].get("name", "") or "").strip(),
            })
            survey_entries.append(entry)
        elif t in ("end_group", "end_repeat"):
            kind = "group" if t == "end_group" else "repeat"
            if not stack:
                add_error(
                    f"[row : {entry['excel_row']}] Unmatched '{entry['data'].get('type')}' without a preceding 'begin_{kind}'.",
                    sheet="survey",
                    row=entry["excel_row"],
                    column="type",
                )
                continue
            if stack[-1]["kind"] == kind:
                stack.pop()
                survey_entries.append(entry)
            else:
                has_matching_ancestor = any(blk["kind"] == kind for blk in stack)
                if has_matching_ancestor:
                    while stack and stack[-1]["kind"] != kind:
                        unclosed = stack.pop()
                        add_error(
                            f"[row : {unclosed['excel_row']}] Unclosed 'begin_{unclosed['kind']}' ('{unclosed['name'] or 'unnamed'}') before 'end_{kind}' on row {entry['excel_row']}.",
                            sheet="survey",
                            row=unclosed["excel_row"],
                            column="type",
                        )
                        survey_entries.append({
                            "excel_row": None,
                            "data": {"type": f"end_{unclosed['kind']}"},
                            "is_synthetic": True,
                        })
                    if stack:
                        stack.pop()
                    survey_entries.append(entry)
                else:
                    top = stack.pop()
                    add_error(
                        f"[row : {entry['excel_row']}] Mismatched '{entry['data'].get('type')}': expected 'end_{top['kind']}' to close 'begin_{top['kind']}' from row {top['excel_row']}.",
                        sheet="survey",
                        row=entry["excel_row"],
                        column="type",
                    )
                    survey_entries.append({
                        "excel_row": None,
                        "data": {"type": f"end_{top['kind']}"},
                        "is_synthetic": True,
                    })
        else:
            survey_entries.append(entry)

    while stack:
        unclosed = stack.pop()
        add_error(
            f"[row : {unclosed['excel_row']}] Unclosed 'begin_{unclosed['kind']}' ('{unclosed['name'] or 'unnamed'}'): missing matching 'end_{unclosed['kind']}'.",
            sheet="survey",
            row=unclosed["excel_row"],
            column="type",
        )
        survey_entries.append({
            "excel_row": None,
            "data": {"type": f"end_{unclosed['kind']}"},
            "is_synthetic": True,
        })

    # 3. Validate choices recursively with quarantine
    quarantined_choices = {}
    def build_choices_dicts(active_indices=None):
        dicts = []
        for idx, entry in enumerate(raw_choices):
            if idx in quarantined_choices:
                q = quarantined_choices[idx]
                if q is not None:
                    dicts.append(copy.deepcopy(q))
                continue
            if active_indices is not None and idx not in active_indices:
                q = _make_quarantined_choice_row(entry, idx, choices_label_keys)
                if q is not None:
                    dicts.append(q)
                continue
            dicts.append(copy.deepcopy(entry["data"]))
        return dicts

    def run_choices(active_indices=None):
        wb = {
            "survey": [{"type": "text", "name": "__probe", "label": "probe"}],
            "choices": build_choices_dicts(active_indices),
            "settings": copy.deepcopy(clean_settings_dicts),
        }
        _run_pyxform_on_dict(wb, form_name)

    def bisect_choices(indices):
        if len(errors) >= MAX_COLLECTED_ERRORS or timed_out() or not indices:
            return
        if len(indices) == 1:
            idx = indices[0]
            if idx in quarantined_choices:
                return
            try:
                run_choices({idx})
            except Exception as exc:
                entry = raw_choices[idx]
                add_error(str(exc), sheet="choices", row=entry["excel_row"], tb=traceback.format_exc())
                quarantined_choices[idx] = _make_quarantined_choice_row(entry, idx, choices_label_keys)
            return
        mid = len(indices) // 2
        left, right = indices[:mid], indices[mid:]
        left_failed = False
        right_failed = False
        try:
            run_choices(set(left))
        except Exception:
            left_failed = True
        try:
            run_choices(set(right))
        except Exception:
            right_failed = True

        if left_failed:
            bisect_choices(left)
        if right_failed and len(errors) < MAX_COLLECTED_ERRORS and not timed_out():
            bisect_choices(right)
        if not left_failed and not right_failed:
            # Cross-row collision inside choices (e.g., duplicate choice name across halves):
            # quarantine the right half row-by-row via recursive check or report once
            for idx in reversed(right):
                if len(errors) >= MAX_COLLECTED_ERRORS or timed_out():
                    break
                if idx in quarantined_choices:
                    continue
                old_q = dict(quarantined_choices)
                quarantined_choices[idx] = None
                try:
                    run_choices(set(indices))
                    # Dropping idx resolved the cross-row collision: blame idx
                    quarantined_choices.clear()
                    quarantined_choices.update(old_q)
                    entry = raw_choices[idx]
                    try:
                        run_choices(set(indices) - {idx})
                    except Exception:
                        pass
                    add_error(
                        f"[row : {entry['excel_row']}] Conflicting or duplicate choice entry on row {entry['excel_row']}.",
                        sheet="choices",
                        row=entry["excel_row"],
                    )
                    quarantined_choices[idx] = _make_quarantined_choice_row(entry, idx, choices_label_keys)
                    return
                except Exception:
                    quarantined_choices.clear()
                    quarantined_choices.update(old_q)
            try:
                run_choices(set(indices))
            except Exception as exc:
                add_error(str(exc), sheet="choices", tb=traceback.format_exc())

    if raw_choices:
        for _ in range(MAX_COLLECTED_ERRORS + 2):
            if len(errors) >= MAX_COLLECTED_ERRORS or timed_out():
                break
            try:
                run_choices(None)
                break
            except Exception as exc:
                msg = str(exc)
                tb = traceback.format_exc()
                _, tbl_row, _ = _parse_exc_location(msg)
                # Try direct row hit first
                direct_hit = False
                if tbl_row is not None and 2 <= tbl_row <= len(raw_choices) + 1:
                    # Map table row k accounting for dropped (None) choices
                    active_c_indices = [
                        i for i in range(len(raw_choices))
                        if i not in quarantined_choices or quarantined_choices[i] is not None
                    ]
                    pos = tbl_row - 2
                    if 0 <= pos < len(active_c_indices):
                        cand_idx = active_c_indices[pos]
                        if cand_idx not in quarantined_choices:
                            try:
                                run_choices({cand_idx})
                            except Exception as cand_exc:
                                entry = raw_choices[cand_idx]
                                add_error(str(cand_exc), sheet="choices", row=entry["excel_row"], tb=traceback.format_exc())
                                quarantined_choices[cand_idx] = _make_quarantined_choice_row(entry, cand_idx, choices_label_keys)
                                direct_hit = True
                if not direct_hit:
                    remaining_c = [i for i in range(len(raw_choices)) if i not in quarantined_choices]
                    before_count = len(errors)
                    bisect_choices(remaining_c)
                    if len(errors) == before_count:
                        add_error(msg, sheet="choices", tb=tb)
                        break

    clean_choices_dicts = build_choices_dicts(None)

    # 4. Recursive survey compilation with quarantine & tree bisection
    quarantined_survey = {}  # idx -> drop_flag (True = drop row, False = replace with safe placeholder)

    def build_survey_dicts(active_indices=None):
        # Names already claimed by active non-quarantined rows so masked placeholders never create duplicate names
        used_names = set()
        for idx, entry in enumerate(survey_entries):
            if idx in quarantined_survey:
                continue
            if active_indices is None or idx in active_indices:
                nm = str(entry["data"].get("name", "") or "").strip()
                if nm:
                    used_names.add(nm)

        dicts = []
        active_pos_to_idx = []
        for idx, entry in enumerate(survey_entries):
            t = _norm_type(entry["data"].get("type"))
            if idx in quarantined_survey:
                drop_flag = quarantined_survey[idx]
                if drop_flag:
                    continue
                safe_name = f"__q_s_{idx}"
                orig_name = str(entry["data"].get("name", "") or "").strip()
                if _is_valid_qname(orig_name) and orig_name not in used_names:
                    safe_name = orig_name
                    used_names.add(safe_name)
                dicts.append(_make_quarantined_survey_row(entry, safe_name, survey_label_keys))
                active_pos_to_idx.append(idx)
                continue

            if active_indices is not None and idx not in active_indices:
                if t in ("end_group", "end_repeat"):
                    dicts.append({"type": t})
                    active_pos_to_idx.append(idx)
                    continue
                safe_name = f"__q_mask_{idx}"
                orig_name = str(entry["data"].get("name", "") or "").strip()
                if _is_valid_qname(orig_name) and orig_name not in used_names:
                    safe_name = orig_name
                    used_names.add(safe_name)
                dicts.append(_make_quarantined_survey_row(entry, safe_name, survey_label_keys))
                active_pos_to_idx.append(idx)
                continue

            dicts.append(copy.deepcopy(entry["data"]))
            active_pos_to_idx.append(idx)

        return dicts, active_pos_to_idx

    def run_survey(active_indices=None):
        s_dicts, pos_map = build_survey_dicts(active_indices)
        wb = {
            "survey": s_dicts,
            "choices": copy.deepcopy(clean_choices_dicts),
            "settings": copy.deepcopy(clean_settings_dicts),
        }
        _run_pyxform_on_dict(wb, form_name)
        return pos_map

    def quarantine_survey_row(idx, exc_msg):
        entry = survey_entries[idx]
        t = _norm_type(entry["data"].get("type"))
        orig_name = str(entry["data"].get("name", "") or "").strip()
        msg_lower = exc_msg.lower()
        is_dup_or_bad_name = (
            "more than one" in msg_lower
            or "duplicate" in msg_lower
            or ("name" in msg_lower and "invalid" in msg_lower)
            or not _is_valid_qname(orig_name)
        )
        if t in ("begin_group", "begin_repeat", "end_group", "end_repeat"):
            # Never drop structural wrappers; neutralize bad properties instead
            quarantined_survey[idx] = False
        else:
            quarantined_survey[idx] = bool(is_dup_or_bad_name)

    def bisect_survey_nodes(nodes):
        if len(errors) >= MAX_COLLECTED_ERRORS or timed_out() or not nodes:
            return

        if len(nodes) == 1:
            node = nodes[0]
            if node["kind"] == "leaf":
                idx = node["idx"]
                if idx in quarantined_survey or survey_entries[idx]["is_synthetic"]:
                    return
                try:
                    run_survey({idx})
                except Exception as exc:
                    msg = str(exc)
                    entry = survey_entries[idx]
                    add_error(msg, sheet="survey", row=entry["excel_row"], tb=traceback.format_exc())
                    quarantine_survey_row(idx, msg)
                return

            # BlockNode: begin_group / begin_repeat + children + end_*
            open_idx = node["open_idx"]
            if open_idx not in quarantined_survey and not survey_entries[open_idx]["is_synthetic"]:
                open_set = {open_idx}
                if node["close_idx"] is not None:
                    open_set.add(node["close_idx"])
                try:
                    run_survey(open_set)
                except Exception as exc:
                    msg = str(exc)
                    entry = survey_entries[open_idx]
                    add_error(msg, sheet="survey", row=entry["excel_row"], tb=traceback.format_exc())
                    quarantine_survey_row(open_idx, msg)

            if node["children"] and len(errors) < MAX_COLLECTED_ERRORS and not timed_out():
                child_indices = _collect_node_indices(node["children"])
                try:
                    run_survey(child_indices)
                except Exception:
                    bisect_survey_nodes(node["children"])
            return

        mid = len(nodes) // 2
        left_nodes, right_nodes = nodes[:mid], nodes[mid:]
        left_indices = _collect_node_indices(left_nodes)
        right_indices = _collect_node_indices(right_nodes)

        left_failed = False
        right_failed = False
        try:
            run_survey(left_indices)
        except Exception:
            left_failed = True
        try:
            run_survey(right_indices)
        except Exception:
            right_failed = True

        if left_failed:
            bisect_survey_nodes(left_nodes)
        if right_failed and len(errors) < MAX_COLLECTED_ERRORS and not timed_out():
            bisect_survey_nodes(right_nodes)

        if not left_failed and not right_failed:
            # Cross-row interaction between left_nodes and right_nodes (e.g., duplicate name across halves)
            combined_indices = left_indices | right_indices
            try:
                run_survey(combined_indices)
            except Exception as cross_exc:
                cross_msg = str(cross_exc)
                cross_tb = traceback.format_exc()
                # Try blaming a row in right_indices whose removal resolves the cross-row error
                resolved = False
                dup_name_match = re.search(r"named\s+['\"]([^'\"]+)['\"]", cross_msg, re.IGNORECASE)
                candidate_indices = []
                if dup_name_match:
                    target_name = dup_name_match.group(1)
                    for r_idx in sorted(right_indices):
                        if str(survey_entries[r_idx]["data"].get("name", "") or "").strip() == target_name:
                            candidate_indices.append(r_idx)
                if not candidate_indices:
                    candidate_indices = sorted(right_indices, reverse=True)

                for cand_idx in candidate_indices:
                    if cand_idx in quarantined_survey or survey_entries[cand_idx]["is_synthetic"]:
                        continue
                    old_q = dict(quarantined_survey)
                    quarantine_survey_row(cand_idx, cross_msg)
                    # Force drop if neutralizing didn't change name conflict
                    if quarantined_survey[cand_idx] is False:
                        quarantined_survey[cand_idx] = True
                    try:
                        run_survey(combined_indices)
                        entry = survey_entries[cand_idx]
                        add_error(cross_msg, sheet="survey", row=entry["excel_row"], tb=cross_tb)
                        resolved = True
                        break
                    except Exception:
                        quarantined_survey.clear()
                        quarantined_survey.update(old_q)
                if not resolved:
                    add_error(cross_msg, sheet="survey", tb=cross_tb)

    survey_tree = _build_survey_tree(survey_entries)

    for _ in range(MAX_COLLECTED_ERRORS + 5):
        if len(errors) >= MAX_COLLECTED_ERRORS or timed_out():
            break
        s_dicts, pos_map = build_survey_dicts(None)
        try:
            _run_pyxform_on_dict({
                "survey": s_dicts,
                "choices": copy.deepcopy(clean_choices_dicts),
                "settings": copy.deepcopy(clean_settings_dicts),
            }, form_name)
            break
        except Exception as exc:
            msg = str(exc)
            tb = traceback.format_exc()
            parsed_sheet, tbl_row, parsed_col = _parse_exc_location(msg)
            direct_hit = False

            if (parsed_sheet is None or parsed_sheet == "survey") and tbl_row is not None:
                pos = tbl_row - 2
                if 0 <= pos < len(pos_map):
                    cand_idx = pos_map[pos]
                    if cand_idx not in quarantined_survey and not survey_entries[cand_idx]["is_synthetic"]:
                        try:
                            run_survey({cand_idx})
                        except Exception as cand_exc:
                            cand_msg = str(cand_exc)
                            entry = survey_entries[cand_idx]
                            add_error(
                                cand_msg,
                                sheet="survey",
                                row=entry["excel_row"],
                                column=parsed_col,
                                tb=traceback.format_exc(),
                            )
                            quarantine_survey_row(cand_idx, cand_msg)
                            direct_hit = True

            if not direct_hit:
                before_count = len(errors)
                bisect_survey_nodes(survey_tree)
                if len(errors) == before_count:
                    add_error(msg, sheet=parsed_sheet or "survey", column=parsed_col, tb=tb)
                    break

    if not errors:
        add_error(str(initial_exc), tb=initial_tb)

    # Sort errors cleanly by sheet order (survey -> choices -> settings -> other), then row number
    sheet_order = {"survey": 0, "choices": 1, "settings": 2}
    errors.sort(key=lambda e: (
        sheet_order.get(str(e.get("sheet") or "").lower(), 3),
        e["row"] if isinstance(e.get("row"), int) else 10**9,
    ))
    return errors[:MAX_COLLECTED_ERRORS], truncated

def _build_field_row_map(input_path):
    mapping = {}
    ext = os.path.splitext(input_path)[1].lower()
    try:
        raw_wb = xls2json_backends.xls_to_dict(input_path) if ext == ".xls" else xls2json_backends.xlsx_to_dict(input_path)
        survey_rows = raw_wb.get("survey") or []
        excel_rows = _extract_sheet_row_numbers(input_path).get("survey") or []
        exact = len(survey_rows) == len(excel_rows)
        for i, row_data in enumerate(survey_rows):
            nm = str(row_data.get("name", "") or "").strip()
            if nm and nm not in mapping:
                er = excel_rows[i] if exact else (excel_rows[i] if i < len(excel_rows) else i + 2)
                mapping[nm] = er
    except Exception:
        pass
    return mapping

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

        field_row_map = _build_field_row_map(input_path)

        return json.dumps({
            "success": True,
            "xml": xml_output,
            "warnings": dedup_warnings,
            "errors": [],
            "errorsTruncated": False,
            "fieldRowMap": field_row_map,
            "surveyJson": survey_json,
            "sheetStats": sheet_stats,
            "pyxformVersion": getattr(pyxform, "__version__", "unknown"),
        })
    except Exception as exc:
        initial_tb = traceback.format_exc()
        collected_errors, errors_truncated = _collect_all_xlsform_errors(input_path, exc, initial_tb)
        first_err = collected_errors[0] if collected_errors else {"message": str(exc), "traceback": initial_tb}
        return json.dumps({
            "success": False,
            "errorMessage": first_err.get("message", str(exc)),
            "traceback": first_err.get("traceback", initial_tb),
            "errors": collected_errors,
            "errorsTruncated": errors_truncated,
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

    // Warm up lxml in the background when native browser XSLTProcessor is absent
    if (typeof self.XSLTProcessor !== 'function') {
      ensureLxml().catch(() => {});
    }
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

  if (type === 'PRELOAD_LXML') {
    if (pyodide) {
      ensureLxml().catch(() => {});
    }
    return;
  }

  if (type === 'XSLT_TRANSFORM') {
    if (!pyodide) {
      self.postMessage({
        type: 'XSLT_RESULT',
        payload: {
          id: payload.id,
          success: false,
          errorMessage: 'WebAssembly runtime is not initialized yet.',
        },
      });
      return;
    }

    try {
      await ensureLxml();
      const rawJson = await runSerialized(async () => {
        pyodide.globals.set('_xslt_xform_xml', payload.xformXml);
        pyodide.globals.set('_xslt_form_xsl', payload.xslForm);
        pyodide.globals.set('_xslt_model_xsl', payload.xslModel);
        return pyodide.runPythonAsync(
          'transform_xslt_lxml(_xslt_xform_xml, _xslt_form_xsl, _xslt_model_xsl)'
        );
      });
      const parsed = JSON.parse(rawJson);
      self.postMessage({
        type: 'XSLT_RESULT',
        payload: {
          id: payload.id,
          success: true,
          formHtml: parsed.formHtml,
          modelXml: parsed.modelXml,
        },
      });
    } catch (err) {
      self.postMessage({
        type: 'XSLT_RESULT',
        payload: {
          id: payload.id,
          success: false,
          errorMessage: err && err.message ? err.message : 'XSLT transformation failed.',
        },
      });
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
      const rawJson = await runSerialized(async () => {
        const uint8 = new Uint8Array(payload.buffer);
        pyodide.FS.writeFile(inputPath, uint8);

        pyodide.globals.set('_input_path', inputPath);
        pyodide.globals.set('_output_path', outputPath);

        return pyodide.runPythonAsync(
          'compile_xlsform_file(_input_path, _output_path)'
        );
      });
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
