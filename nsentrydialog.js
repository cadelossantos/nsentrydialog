/**
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 */
define([], function () {
  'use strict';

  // nsentrydialog - a standalone entry-dialog for editing a plain `data`
  // object. Extracted and adapted from the gantt task editor, then reworked
  // into an nsd/EntryDialog API. Public API is
  // `create(formLayout, data, callbacks)` returning the full merged object.

  const MODULE_NAME = 'nsentrydialog';
  const STYLE_ID = 'nsentrydialog-plugin-styles';
  const EDITOR_COLUMN_WIDTH = 350;
  const FIELD_COLUMN_PADDING = 8; // .nsd-field-col horizontal padding (shared with the action bar alignment)
  const DEFAULT_GRID_COLUMNS = 1; // used when formLayout.columns is omitted
  const TABLE_COLUMN_MIN_WIDTH = 120; // floor for width-less table columns so they never crush
  const TABLE_SELECT_COLUMN_WIDTH = 34; // fixed width of a selectable table's leading checkbox column
  let instanceCounter = 0;

  // Vertical scrollbar width of the current environment (cached after first
  // measure). Used to widen .nsd-editor-fields so its fixed-px grid always has
  // the full columns*EDITOR_COLUMN_WIDTH available even when a scrollbar shows.
  let _nsdScrollbarWidth = null;
  function measureScrollbarWidth() {
    if (_nsdScrollbarWidth != null) return _nsdScrollbarWidth;
    if (typeof document === 'undefined' || !document.body) return (_nsdScrollbarWidth = 0);
    const probe = document.createElement('div');
    probe.style.cssText = 'position:absolute;left:-9999px;top:-9999px;width:50px;height:50px;overflow:scroll;visibility:hidden;';
    document.body.appendChild(probe);
    _nsdScrollbarWidth = probe.offsetWidth - probe.clientWidth;
    document.body.removeChild(probe);
    return _nsdScrollbarWidth;
  }

  function safeLog(method, title, details) {
    try {
      const c = typeof console !== 'undefined' ? console : null;
      if (!c) return;
      const fn = c[method] && typeof c[method] === 'function' ? c[method].bind(c) : c.log.bind(c);
      if (details !== undefined) fn(`[${title}]`, details);
      else fn(`[${title}]`);
    } catch (e) {
      // no-op
    }
  }

  function toLocalDateStr(date) {
    const d = new Date(date);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function parseZoneDate(value) {
    if (value instanceof Date) return value;
    if (typeof value === 'string') {
      const m = value.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
      if (m) return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
    }
    return new Date(value);
  }

  // A stored value that carries a timezone designator (what JSON makes of a saved
  // Date) denotes that instant; anything else is a wall-clock string.
  const STORED_INSTANT_RE = /(?:z|[+-]\d{2}:?\d{2})$/i;

  /**
   * Parse a date/datetime value for the INLINE edit path: a serialized instant is
   * read as that instant, so a stored '2026-12-02T20:00:00.000Z' and the control's
   * local Date represent the same moment in every timezone. Wall-clock strings
   * ('2026-12-02', '2026-12-02T15:00') keep parseZoneDate's local reading, and so
   * does the legacy table path, which never calls this.
   */
  function parseStoredDate(value) {
    if (value instanceof Date) return value;
    if (typeof value === 'string' && STORED_INSTANT_RE.test(value.trim())) {
      const instant = new Date(value);
      if (!isNaN(instant.getTime())) return instant;
    }
    return parseZoneDate(value);
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  const SAFE_COLOR_RE =
    /^(#[0-9a-fA-F]{3,8}|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(,\s*[\d.]+\s*)?\)|hsla?\(\s*\d{1,3}\s*,\s*\d{1,3}%?\s*,\s*\d{1,3}%?\s*(,\s*[\d.]+\s*)?\)|transparent|inherit|currentcolor)$/i;

  function sanitizeColor(value) {
    if (!value) return '';
    const str = String(value).trim();

    // Reject if too long or contains semicolons (CSS injection vector)
    if (str.length > 50 || str.indexOf(';') !== -1) {
      return '';
    }

    return SAFE_COLOR_RE.test(str) ? str : '';
  }

  // Deep clone for the modal's base-data snapshot (supports Date + nested
  // structures). Used by create() for the discard value object. The copied
  // editor code does not use this; it is modal-specific.
  function deepClone(o) {
    if (o == null) return o;
    if (Array.isArray(o))
      return o.map(function (x) {
        return deepClone(x);
      });
    if (o instanceof Date) return new Date(o.getTime());
    if (typeof o === 'object') {
      const out = {};
      for (let k in o) if (Object.prototype.hasOwnProperty.call(o, k)) out[k] = deepClone(o[k]);
      return out;
    }
    return o;
  }

  // Inline SVG close (X) icon, shared by the editor title-bar close button and
  // the tag-chip remove affordance. Same 30x30 glyph as nsprogressdialog;
  // fill="currentColor" lets each host element's color/opacity drive it. Sized
  // entirely via CSS (the .nsd-close-ico rules), so it carries no width/height.
  const CLOSE_ICO_SVG = `<svg class="nsd-close-ico" fill="currentColor" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 30 30"><path d="M 7 4 C 6.744125 4 6.4879687 4.0974687 6.2929688 4.2929688 L 4.2929688 6.2929688 C 3.9019687 6.6839688 3.9019687 7.3170313 4.2929688 7.7070312 L 11.585938 15 L 4.2929688 22.292969 C 3.9019687 22.683969 3.9019687 23.317031 4.2929688 23.707031 L 6.2929688 25.707031 C 6.6839688 26.098031 7.3170313 26.098031 7.7070312 25.707031 L 15 18.414062 L 22.292969 25.707031 C 22.682969 26.098031 23.317031 26.098031 23.707031 25.707031 L 25.707031 23.707031 C 26.098031 23.316031 26.098031 22.682969 25.707031 22.292969 L 18.414062 15 L 25.707031 7.7070312 C 26.098031 7.3170312 26.098031 6.6829688 25.707031 6.2929688 L 23.707031 4.2929688 C 23.316031 3.9019687 22.682969 3.9019687 22.292969 4.2929688 L 15 11.585938 L 7.7070312 4.2929688 C 7.5115312 4.0974687 7.255875 4 7 4 z"></path></svg>`;

  // Read-only checkbox glyphs (carbon checked--filled box, interface unchecked
  // outline). fill/stroke use currentColor so each host element's color drives
  // them; sized entirely via CSS (.nsd-readonly-check rules).
  const CHK_ICO_SVG = `<svg class="nsd-readonly-check" fill="currentColor" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><path d="M26,4H6A2,2,0,0,0,4,6V26a2,2,0,0,0,2,2H26a2,2,0,0,0,2-2V6A2,2,0,0,0,26,4ZM14,21.5,9,16.5427,10.5908,15,14,18.3456,21.4087,11l1.5918,1.5772Z"/></svg>`;
  const UNCHK_ICO_SVG = `<svg class="nsd-readonly-check" fill="none" stroke="currentColor" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M4 7.2V16.8C4 17.92 4 18.48 4.218 18.908C4.41 19.284 4.715 19.59 5.092 19.782C5.519 20 6.079 20 7.197 20H16.803C17.921 20 18.48 20 18.907 19.782C19.284 19.59 19.59 19.284 19.782 18.908C20 18.481 20 17.922 20 16.804V7.197C20 6.079 20 5.519 19.782 5.092C19.59 4.715 19.284 4.41 18.907 4.218C18.48 4 17.92 4 16.8 4H7.2C6.08 4 5.52 4 5.092 4.218C4.715 4.41 4.41 4.715 4.218 5.092C4 5.52 4 6.08 4 7.2Z" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

  // Cached source node for _closeIcon(); callers always receive a clone, so the
  // cache stays valid across editor teardown/reopen.
  let _closeSvg = null;

  function _buildCloseSvg() {
    const wrap = document.createElement('span');
    wrap.innerHTML = CLOSE_ICO_SVG;
    return wrap.children[0];
  }

  function _closeIcon() {
    if (!_closeSvg) _closeSvg = _buildCloseSvg();
    return _closeSvg.cloneNode(true);
  }

  const ENTRY_DIALOG_CSS = `
    :root {
      --warn-red: #b91c1c;
      --warn-yellow: #f59e0b;
      --theme: #607799;
      --accent: #0067a0;
      --accent-dark: #004e7a;
      --accent-bg: rgba(0,103,160,.08);
      --code-bg: #eef1f6;
      --border: #c8cdd3;
      --border-light: #e0e0e0;
      --text: #54585e;
      --text-h: #1a1e26;
      --sans: system-ui, -apple-system, Arial, sans-serif;
      font-family: var(--sans);
    }
    .nsd-btn { padding: 6px 16px; border: none; border-radius: 4px; cursor: pointer; font-size: 12px; font-weight: 600; transition: background 0.2s ease; min-width: 76px; box-sizing: border-box; }
    .nsd-btn:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    .nsd-btn-primary { background: var(--accent); color: white; }
    .nsd-btn-primary:hover { background: var(--accent-dark); }
    .nsd-btn-secondary { background: white; color: var(--text-h); border: 1px solid var(--border); }
    .nsd-btn-secondary:hover { background: #f5f5f5; }
    .nsd-editor { position: fixed; z-index: 2000; background: white; border-radius: 6px; box-shadow: 0 4px 12px rgba(0,0,0,.15); padding: 12px; min-width: 250px; font-family: var(--sans); max-height: calc(90vh - 40px); display: flex; flex-direction: column; }
    .nsd-modal-backdrop { position: fixed; top: 0; left: 0; right: 0; bottom: 0; background: rgba(0,0,0,.35); z-index: 1999; }
    .nsd-editor-header { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 12px; margin: -12px -12px 12px; background: var(--theme); border-bottom: 1px solid var(--border-light); border-radius: 6px 6px 0 0; font-size: 12px; font-weight: 600; color: var(--text-h); cursor: move; user-select: none; }
    .nsd-editor-controls { display: flex; gap: 6px; flex: none; }
    .nsd-editor-title { font-size: 12px; font-weight: 600; color: white; flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .nsd-editor-close { width: 24px; height: 24px; padding: 2px 2px; border-radius: 0; border: 1px solid transparent; background: transparent; color: white; font-size: 16px; line-height: 1; cursor: pointer; display: flex; align-items: center; justify-content: center; transition: background .15s, border-color .15s; }
    .nsd-editor-close:hover { background: var(--code-bg); border-color: var(--border); color: var(--text-h); }
    .nsd-editor-close .nsd-close-ico { width: 12px; height: 12px; display: block; }
    .nsd-editor-label { display: block; font-size: 12px; color: var(--accent); margin-bottom: 2px; text-transform: uppercase; }
    .nsd-number-field { text-align: right; }
    .nsd-editor-field:not(textarea) { height: 32px; box-sizing: border-box; }
    .nsd-editor-fields { flex: 1 1 auto; overflow-y: auto; min-height: 0; }
    .nsd-editor-row-break { flex-basis: 100%; width: 0; height: 0; }
    .nsd-checkbox { display: flex; align-items: center; gap: 6px; font-size: 9pt; }
    .nsd-checkbox-group { display: flex; flex-direction: column; margin: 2px 0; font-size: 9pt; }
    .nsd-cg-item { flex: 1 1 100%; display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--text-h); }
    .nsd-field-readonly.nsd-cg-item { gap: 6px; }
    .nsd-readonly-check { width: 14px; height: 14px; display: inline-block; vertical-align: middle; flex: none; }
    .nsd-cg-item .nsd-readonly-check { width: 14px; height: 14px; }
    .nsd-checkbox-input { margin: 2px 0; }
    .nsd-table-row.active .nsd-table-cell:has(.nsd-table-checkbox) { padding: 0; display: flex; align-items: center; justify-content: center; }
    .nsd-table-checkbox { height: 35px; margin: 2px 0; }
    .nsd-editor-actions { display: flex; gap: 8px; justify-content: flex-end; margin-top: 8px; flex: 0 0 auto; }
    .nsd-tag-input-wrapper { position: relative; }
    .nsd-select-label { font-size: 12px; color: var(--text-h); padding: 2px 4px; flex: 1; }
    .nsd-single-select .nsd-select-label { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .nsd-field-readonly { display: inline-flex; align-items: center; flex-wrap: wrap; gap: 4px; width: 100%; min-height: 32px; box-sizing: border-box; padding-left: 0; }
    .nsd-tag-input { display: flex; flex-wrap: wrap; gap: 4px; padding: 4px; border: 1px solid var(--border); border-radius: 4px; cursor: pointer; box-sizing: border-box; background: white; align-items: center; min-height: 32px; }
    .nsd-tag-input:focus-within { outline: 2px solid var(--accent); outline-offset: -1px; }
    .nsd-tag-chip { display: inline-flex; align-items: center; gap: 4px; padding: 2px 6px; background: var(--accent-bg); border-radius: 3px; font-size: 11px; color: var(--accent-dark); font-weight: 600; white-space: nowrap; }
    .nsd-tag-chip-text { position: relative; top: -1px; }
    .nsd-tag-chip-remove { cursor: pointer; font-size: 12px; line-height: 1; opacity: 0.6; margin-left: 2px; }
    .nsd-tag-chip .nsd-tag-chip-remove { align-self: center; }
    .nsd-tag-chip-remove:hover { opacity: 1; }
    .nsd-tag-chip-remove .nsd-close-ico { width: 10px; height: 10px; display: block; }
    .nsd-tag-placeholder { color: #999; font-size: 12px; padding: 2px 4px; }
    .nsd-tag-dropdown { position: absolute; z-index: 1000; background: white; border: 1px solid var(--border); border-radius: 4px; box-shadow: 0 4px 12px rgba(0,0,0,.15); max-height: 200px; overflow-y: auto; min-width: 200px; left: 0; right: 0; }
    .nsd-tag-option { display: flex; align-items: center; gap: 8px; padding: 6px 10px; cursor: pointer; font-size: 12px; color: var(--text-h); }
    .nsd-tag-option:hover { background: var(--accent-bg); }
    .nsd-tag-option.selected { background: var(--accent-bg); font-weight: 600; }
    .nsd-tag-option.disabled { opacity: 0.5; cursor: default; pointer-events: none; }
    .nsd-field-required { color: #ef4444; }
    .nsd-field-invalid { outline: 2px solid #ef4444; border-radius: 4px; }
    .nsd-date-wrapper { position: relative; display: inline-block; width: 100%; }
    .nsd-date-wrapper input[type="date"], .nsd-date-wrapper input[type="datetime-local"] { width: 100%; box-sizing: border-box; }
    .nsd-date-wrapper input[type="date"]::-webkit-calendar-picker-indicator,
    .nsd-date-wrapper input[type="datetime-local"]::-webkit-calendar-picker-indicator {
      position: absolute; inset: 0; width: 100%; height: 100%;
      opacity: 0; cursor: pointer; margin: 0; padding: 0;
    }
    .nsd-date-icon { position: absolute; right: 6px; top: 50%; transform: translateY(-50%); pointer-events: none; }
    .nsd-table-field { border: 1px solid var(--border); border-radius: 4px; margin-top: 2px; overflow: visible; }
    .nsd-table-scroll { overflow-x: auto; overflow-y: auto; }
    .nsd-table-header { position: sticky; top: 0; z-index: 1; }
    /* Stretch header cells to the full row height so every header band matches, even
       when a column's label wraps to two lines and its neighbour's does not. */
    .nsd-table-header .nsd-table-row { align-items: stretch; }
    .nsd-table-header .nsd-table-cell { background: var(--code-bg); border-bottom: 1px solid var(--border); font-size: 11px; font-weight: 700; color: var(--text-h); text-transform: uppercase; padding: 3px 12px; }
    .nsd-table-header .nsd-table-cell:first-child { border-radius: 3px 0 0 0; }
    .nsd-table-header .nsd-table-cell:last-child { border-radius: 0 3px 0 0; }
    .nsd-table-cell.nsd-table-select-cell { flex: 0 0 34px; padding: 3px 0 !important; align-self: stretch; box-sizing: border-box; display: flex; align-items: center; justify-content: center; }
    .nsd-table-header .nsd-table-cell.nsd-table-select-cell { padding: 3px 0 !important; align-self: stretch; }
    .nsd-table-select-all, .nsd-table-row-select { margin: 0 !important; vertical-align: middle; cursor: pointer; }
    .nsd-table-search { width: 200px; display: block; margin: 0 0 8px auto; padding: 4px 6px; border: 1px solid var(--border); border-radius: 4px; font-size: 12px; height: 32px; box-sizing: border-box; }
    /* Tables with a literal search: true only: the field's label and its search
       box share one row (label left, 200px box right, vertically centered) and the
       table always starts on its own row below them. The box keeps its previous 8px
       gap below the row, and the table's own margin-top is dropped because flex
       items do not collapse margins. The empty ::after item (order 1) takes a full
       flex line of its own, so the table wraps even when an explicit px width would
       fit beside the label; the table's flex basis stays auto, so its own inline
       width (100% by default, or field.width px) is what it renders at. Every other
       field keeps the plain block wrapper. */
    .nsd-field-has-search { display: flex; flex-wrap: wrap; align-items: center; }
    .nsd-field-has-search::after { content: ''; flex: 0 0 100%; height: 0; order: 1; }
    .nsd-field-has-search > .nsd-editor-label { flex: 1 1 0; min-width: 0; margin: 0 8px 8px 0; }
    .nsd-field-has-search > .nsd-table-search { flex: 0 0 200px; margin: 0 0 8px 0; }
    .nsd-field-has-search > .nsd-table-field { flex: 0 0 auto; order: 2; margin-top: 0; }
    .nsd-field-has-search > .nsd-field-summary { flex: 0 0 100%; order: 2; }
    .nsd-table-no-matches { padding: 8px 12px; font-size: 12px; color: var(--text); font-style: italic; }
    .nsd-table-row { display: flex; align-items: center; }
    .nsd-table-row-cells { display: flex; align-items: center; }
    .nsd-table-rows .nsd-table-row:not(.active) .nsd-table-row-cells { flex: 1 1 0; }
    .nsd-table-rows .nsd-table-row { border-bottom: 1px solid var(--border-light); cursor: pointer; }
    .nsd-table-rows .nsd-table-row:hover:not(.active) .nsd-table-cell { background: rgba(0,103,160,.06); }
    .nsd-table-field.nsd-table-readonly .nsd-table-row { cursor: default; }
    .nsd-table-field.nsd-table-readonly .nsd-table-row:hover:not(.active) .nsd-table-cell { background: none; }
    .nsd-table-rows .nsd-table-row.active { flex-direction: column; align-items: stretch; }
    .nsd-table-rows .nsd-table-row.active .nsd-table-cell { background: white; }
    .nsd-table-rows .nsd-table-row:last-child { border-bottom: none; }
    .nsd-table-cell { min-width: 0; padding: 3px 4px; box-sizing: border-box; font-size: 12px; }
    .nsd-table-static { display: inline-block; width: 100%; padding: 0 8px; box-sizing: border-box; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .nsd-table-rows .nsd-table-row.active .nsd-table-static { height: 35px; line-height: 32px; margin: -3px 0; }
    .nsd-table-row-actions { display: flex; justify-content: flex-start; align-items: flex-start; gap: 6px; padding: 0 4px 4px 4px; box-sizing: border-box; background: var(--code-bg); border-top: 1px solid var(--border); }
    .nsd-table-row-actions-box { display: inline-flex; align-items: center; gap: 6px; padding: 4px 6px; background: white; border: 1px solid var(--border); border-top: none; border-radius: 0 0 4px 4px; }
    .nsd-table-add-row { text-align: center; padding: 5px; font-size: 12px; color: var(--accent); cursor: pointer; border-top: 1px dashed var(--border); border-radius: 0 0 3px 3px; }
    .nsd-table-empty { padding: 8px 12px; font-size: 12px; color: var(--text); font-style: italic; }
    .nsd-table-add-row:hover { background: var(--accent-bg); }
    /* Inline (live) tables only. Their header band is stretched to the body rows' width,
       its cells share one height and never wrap unevenly, live controls keep the header's
       text inset, and nothing paints outside its cell. Every rule is scoped to
       .nsd-table-inline, so any other table renders exactly as before. */
    .nsd-table-inline .nsd-table-header { background: var(--code-bg); border-radius: 3px 3px 0 0; }
    .nsd-table-inline .nsd-table-header .nsd-table-row { align-items: stretch; }
    .nsd-table-inline .nsd-table-header .nsd-table-cell { display: flex; align-items: center; overflow: hidden; white-space: nowrap; }
    .nsd-table-inline .nsd-table-head-label { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .nsd-table-inline .nsd-table-cell .nsd-table-checkbox { height: auto; margin: 0; }
    .nsd-table-inline .nsd-table-cell .nsd-tag-dropdown { min-width: 0; max-width: 100%; }
    .nsd-table-inline .nsd-table-cell > input,
    .nsd-table-inline .nsd-table-cell > textarea { margin: 0 1px; max-width: calc(100% - 2px); resize: none; }
    .nsd-table-inline .nsd-table-cell .nsd-date-wrapper { width: calc(100% - 2px); margin: 0 1px; }
    .nsd-table-inline .nsd-table-cell .nsd-select-label { padding-left: 3px; padding-right: 3px; }
    .nsd-summary-warn { font-size: 11px; color: #ef4444; padding: 2px 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; cursor: help; max-width: 100%; }
    .nsd-tag-option-name { min-width: 0; }
    .nsd-tag-option-name.is-conflict { color: #ef4444; font-weight: 600; }
    .nsd-tag-search { width: 100%; padding: 6px 8px; font-size: 12px; border: none; border-bottom: 1px solid var(--border); box-sizing: border-box; outline: none; background: transparent; }
    .nsd-tag-search:focus { border-bottom-color: var(--accent); }
    .nsd-tag-no-results { padding: 12px 8px; font-size: 12px; color: #999; text-align: center; }
    .nsd-tooltip { position: fixed; background: white; color: var(--text-h); padding: 12px; border-radius: 6px; font-size: 12px; pointer-events: none; z-index: 3000; box-shadow: 0 4px 12px rgba(0,0,0,.3); min-width: 200px; border: 1px solid var(--border); }
    .nsd-tooltip.is-warn, .nsd-tooltip.is-warn-yellow { min-width: 0; max-width: 320px; color: #fff; }
    .nsd-tooltip.is-warn { background: var(--warn-red); border-color: var(--warn-red); }
    .nsd-tooltip.is-warn-yellow { background: var(--warn-yellow); border-color: var(--warn-yellow); }
  `;

  function injectCss() {
    if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) {
      return;
    }
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.type = 'text/css';
    style.appendChild(document.createTextNode(ENTRY_DIALOG_CSS));
    document.head.appendChild(style);
  }

  // Modal-specific editor host. Stands in for the original plugin instance so
  // the copied editor methods below run against a standalone object instead of a
  // chart. It carries exactly the chart state members the editor touches, plus
  // the modal hooks (_pendingResult / _torn). $ is the page's jQuery; the
  // editor/backdrop mount on document.body (position:fixed).
  function EntryDialog(options, $) {
    this.$ = $;
    this.$el = $(document.body);
    this.id = `nsentrydialog-${++instanceCounter}`;
    this.ns = `.nsd.${this.id}`;
    this.options = options || {};

    // Editor state members (mirrors the chart's editor state).
    this._$editor = null;
    this._$backdrop = null;
    this._currentData = null;
    this._dataId = null;
    this._activeFormLayout = null;
    this._editorDirty = false;
    this._editorValues = {};
    this._snapshotCache = null;
    this._fieldChangeVisited = null;
    this._saving = false;
    // Table features: the rows a rejected table write restores. Values and
    // selection flags are snapshotted and restored as a unit. All per-table state
    // is prototype-free, so a field called 'constructor' or '__proto__' is just a
    // key and can never resolve to an inherited property.
    this._tableRollbackSnapshots = Object.create(null);
    // The raw seeded rows of a selection-effective table, kept for the column
    // resolvers that read the table while its markup is not mounted yet.
    this._tableSeedRows = Object.create(null);
    // Per-table publication guard for an inline auto-commit: the tables it is
    // held for, and the rows staged while it is held.
    this._tableGuard = null;
    this._tableStagedRows = Object.create(null);
    // The tables whose selection changed while that inline publication is in
    // flight. A selection-only change is invisible to the flagless publication,
    // so its single publication marks the dialog dirty from this record, which
    // is consumed there or dropped when the publication is rejected.
    this._tablePendingSelection = Object.create(null);
    // The uncommitted draft of a click-to-edit table's active row: per table, the
    // row's DOM index, each column's current draft value and the values whose
    // column onChange already ran live (see _liveColumnCellChange).
    this._liveColumnDraft = Object.create(null);
    // True while an inline commit publishes: nested dispatches belong to that
    // gesture and must not start a new one.
    this._inlinePublication = false;

    // Guard flags for document/window handler registration (registered once).
    this._editorEscHandler = false;
    this._editorResizeHandler = false;
    this._editorDragHandler = false;
    this._tagInputDocHandler = false;
    this._tagTooltipDocHandler = false;
    this._editorDragState = null;

    // Modal hooks.
    this._pendingResult = null;
    this._torn = false;
    // create()-supplied customization (formLayout.title / formLayout.buttons).
    this._title = null;
    this._buttons = null;
    // Result code to emit from a commit; set by a custom button click so the
    // shared save pipeline emits that button's code instead of the default 1.
    this._saveEditorResult = null;

    // The editor's option-hint / summary warn tooltip (copied _$showWarnTooltip
    // expects this element, created exactly as the chart does).
    this.$warnTooltip = this.$(
      `<div class="nsd-tooltip is-warn" id="${this.id}-warn-tooltip" style="display:none;"></div>`
    ).appendTo(document.body);
  }

  EntryDialog.prototype.buildEditor = function () {
    if (this._$editor) return;

    const self = this;
    this._$editor = this.$(
      `<div class="nsd-editor" id="${this.id}-editor" style="display:none;">\t\t<div class="nsd-editor-header"><span class="nsd-editor-title"></span><div class="nsd-editor-controls"><button type="button" class="nsd-editor-close" title="Close" aria-label="Close"></button></div></div>\t\t<div class="nsd-editor-fields"></div>\t\t<div class="nsd-editor-actions"></div>\t</div>`
    ).appendTo(this.$el);

    // Icon-only close button; title/aria-label carry the accessible name.
    this._$editor.find('.nsd-editor-close').append(_closeIcon());

    // Modal backdrop below the editor, above the chart (z-index 1999/2000)
    this._$backdrop = this.$(
      `<div class="nsd-modal-backdrop" id="${this.id}-editor-backdrop" style="display:none;"></div>`
    ).appendTo(this.$el);

    // Dirty tracking: any user input in the editor marks unsaved changes. The
    // programmatic .val() writes (e.g. date recomputes) never fire events, so
    // they cannot false-positive.
    this._$editor.on(`input${this.ns} change${this.ns}`, 'input, select, textarea, .nsd-tag-input', function () {
      const $el = self.$(this);
      // The table search box filters rows only - it changes no value.
      if ($el.hasClass('nsd-table-search')) return;
      // A live cell of an inline table commits (and dirties) through its own
      // auto-commit, so a rejected edit leaves the dialog clean.
      if (self._isInlineCellControl($el)) return;
      // The dropdown's option search inside a live select cell only filters the
      // cell's choices, so it is not an edit either (legacy tables are unchanged).
      if ($el.hasClass('nsd-tag-search')) {
        const $cell = $el.closest('.nsd-table-cell');
        if ($cell.length && self._isInlineCellControl($cell.find('[data-col-key]').first())) return;
      }
      self._editorDirty = true;
    });

    // Enforce an optional per-group max selection cap: checking past the cap
    // snaps the extra box back off. Unchecking is always allowed. No cap when
    // data-max is unset / 0 / non-positive.
    this._$editor.on(`change${this.ns}`, '.nsd-checkbox-group .nsd-cb-group-item', function (e) {
      const $group = self.$(this).closest('.nsd-checkbox-group');
      const max = parseInt($group.data('max'), 10);
      if (!(max > 0)) return; // no cap (undefined / 0 / NaN)
      if (self.$(this).prop('checked') && $group.find('.nsd-cb-group-item:checked').length > max) {
        self.$(this).prop('checked', false); // reject over-selection, snap back
      }
    });

    // Title-bar close (x): a dismiss affordance - prompts on unsaved changes
    // like ESC/backdrop, and reports the same empty discard as the others.
    this._$editor.on('click', '.nsd-editor-close', function (e) {
      e.stopPropagation();
      self._requestClose(null);
    });

    // Table field (sublist-style): click a read-only row to activate it for
    // editing; OK commits, Cancel discards, Remove deletes the active line.
    this._$editor.on('click', '.nsd-table-rows .nsd-table-row', function (e) {
      // Ignore clicks on the row's own inputs/buttons/dropdowns/actions
      if (
        self.$(e.target).closest('input, select, button, .nsd-tag-input, .nsd-tag-dropdown, .nsd-table-row-actions')
          .length
      ) {
        return;
      }
      const $row = self.$(this);
      const cfg = self._getTableConfig($row);
      if (
        cfg.field &&
        (cfg.field.readonly === true || (self._activeFormLayout && self._activeFormLayout.view === true))
      )
        return; // static table
      // Already editing this row: clicking a non-input cell must not re-render
      // it (rebuilding would reset uncommitted typed values).
      if ($row.hasClass('active')) return;
      const $field = $row.closest('.nsd-table-field');
      // The clicked row's committed value is the only identity it keeps once the
      // commit below rebuilds the table: the row elements are replaced and their
      // positions can move. Keys are sorted so an equivalent row matches whatever
      // order the replacement built them in.
      const rowKey = (entry) => {
        const obj = entry || {};
        return JSON.stringify(
          Object.keys(obj)
            .sort()
            .map(function (k) {
              return [k, obj[k]];
            })
        );
      };
      const targetKey = rowKey(self._readTableRowValue($row));
      // Switching lines: auto-commit the previous line's entered values (like
      // pressing OK); a fully-blank added row is removed instead
      const $active = self._$editor.find('.nsd-table-rows .nsd-table-row.active').first();
      if ($active.length && !$active.is($row)) {
        const $activeField = $active.closest('.nsd-table-field');
        const read = self._readTableRowInputs($active, self._getTableConfig($active).columns);
        if (!read.anyValue) {
          $active.remove(); // blank added row: discard entirely
          self._applyTableFilter($activeField);
          self._clearLiveColumnDraft($activeField.data('field-name'));
        } else if (self._commitTableRow($active) === 'invalid') {
          return; // stay on the invalid row so the user can fix or cancel
        }
      }
      // The commit above can rebuild this table (a column callback that rewrites its
      // own rows), which detaches the node clicked here: the row to edit is then the
      // one still holding the clicked row's committed value. An ambiguous or missing
      // match activates nothing rather than the wrong row.
      let $target = $row;
      if ($field.length && !self.$.contains(document, $row[0])) {
        const $matches = $field.find('.nsd-table-rows .nsd-table-row').filter(function () {
          return self.$.contains(document, this) && rowKey(self._readTableRowValue(self.$(this))) === targetKey;
        });
        $target = $matches.length === 1 ? $matches : self.$();
      }
      if ($target.length) self._rerenderTableRow($target, true);
    });

    this._$editor.on('click', '.nsd-table-row-ok', function (e) {
      e.stopPropagation();
      const $row = self.$(this).closest('.nsd-table-row');
      self._commitTableRow($row);
    });

    this._$editor.on('click', '.nsd-table-row-cancel', function (e) {
      e.stopPropagation();
      const $row = self.$(this).closest('.nsd-table-row');
      // A never-committed row is discarded entirely; a committed row reverts to
      // its last committed values
      const activeVal = self._readTableRowValue($row);
      const hasValue = Object.keys(activeVal).some(function (k) {
        return activeVal[k] !== undefined && activeVal[k] !== '';
      });
      const $field = $row.closest('.nsd-table-field');
      if (!hasValue) {
        $row.remove();
        self._applyTableFilter($field);
      } else {
        self._rerenderTableRow($row, false);
      }
      // The draft ends with the row: everything the callback wrote is discarded.
      self._clearLiveColumnDraft($field.length ? $field.data('field-name') : null);
    });

    this._$editor.on('click', '.nsd-table-row-remove', function (e) {
      e.stopPropagation();
      const $field = self.$(this).closest('.nsd-table-field');
      self.$(this).closest('.nsd-table-row').remove();
      self._editorDirty = true;
      self._$editor.find('.nsd-field-invalid').removeClass('nsd-field-invalid');
      if ($field.length) self._applyTableFilter($field);
      if ($field.length) self._clearLiveColumnDraft($field.data('field-name'));
      if ($field.length) self._dispatchTableFieldChange($field.data('field-name'));
    });

    // Table selection (a literal `selectable: true` on a literal `readonly: true`
    // table): a row checkbox writes that row's own `selected` flag, the header
    // box selects every row the filter leaves visible. Selection is Save-only -
    // it never changes a field value and never dispatches.
    this._$editor.on(`change${this.ns}`, '.nsd-table-row-select', function () {
      const $row = self.$(this).closest('.nsd-table-row');
      const $field = $row.closest('.nsd-table-field');
      if (!$field.length) return;
      if (!self._tableModes(self._getLayoutField($field.attr('data-field-name'))).selectable) return;
      self._setRowSelected($row, self.$(this).prop('checked'));
      self._editorDirty = true;
      self._syncTableSelectAll($field);
    });

    this._$editor.on(`change${this.ns}`, '.nsd-table-select-all', function () {
      const $field = self.$(this).closest('.nsd-table-field');
      if (!$field.length) return;
      if (!self._tableModes(self._getLayoutField($field.attr('data-field-name'))).selectable) return;
      const $rows = $field.find('.nsd-table-rows .nsd-table-row').not('.nsd-row-filtered');
      // Some (or none) checked selects them all; when every visible row is
      // already checked the click clears them. Hidden rows keep their flags.
      const checked = $rows.find('.nsd-table-row-select:checked').length;
      const selectAll = checked < $rows.length;
      $rows.each(function () {
        self._setRowSelected(self.$(this), selectAll);
        self.$(this).find('.nsd-table-row-select').prop('checked', selectAll);
      });
      self._editorDirty = true;
      self._syncTableSelectAll($field);
    });

    this._$editor.on('click', '.nsd-table-add-row', function (e) {
      e.stopPropagation();
      const $field = self.$(this).closest('.nsd-table-field');
      if (!$field.length) return;
      const fieldName = $field.data('field-name');
      const layoutField = (
        self._activeFormLayout && Array.isArray(self._activeFormLayout.fields) ? self._activeFormLayout.fields : []
      ).find(function (f) {
        return f && f.name === fieldName;
      });
      // Switching lines: auto-commit the previous line's entered values (like
      // pressing OK); a fully-blank added row is removed instead
      const $active = self._$editor.find('.nsd-table-rows .nsd-table-row.active').first();
      if ($active.length) {
        const $activeField = $active.closest('.nsd-table-field');
        const read = self._readTableRowInputs($active, self._getTableConfig($active).columns);
        if (!read.anyValue) {
          $active.remove(); // blank added row: discard entirely
          self._applyTableFilter($activeField);
          self._clearLiveColumnDraft($activeField.data('field-name'));
        } else if (self._commitTableRow($active) === 'invalid') {
          return; // stay on the invalid row so the user can fix or cancel
        }
      }
      const nextIndex = $field.find('.nsd-table-rows .nsd-table-row').length;
      let initEntry = null;
      if (layoutField && typeof layoutField.rowInit === 'function') {
        const rowCtx = self._buildCtx({ table: fieldName, rowIndex: nextIndex, value: {} });
        try {
          const initObj = layoutField.rowInit(rowCtx) || {};
          if (initObj && typeof initObj === 'object' && Object.keys(initObj).length) initEntry = initObj;
        } catch (err) {
          safeLog('error', `${MODULE_NAME}:rowInit`, (err && err.message) || err);
        }
      }
      // A new row is uncommitted until OK / row switch: the rowInit seed values
      // live only in its inputs, so Cancel discards the row instead of
      // re-rendering it as a committed row holding just the seed
      const $newRow = self.$(
        self._buildTableRowHtml((layoutField && layoutField.columns) || [], initEntry, layoutField, true, nextIndex)
      );
      $newRow.find('.nsd-table-row-value').val('{}');
      $field.find('.nsd-table-rows').append($newRow);
      self._applyTableFilter($field);
      self._editorDirty = true;
      self._$editor.find('.nsd-field-invalid').removeClass('nsd-field-invalid');
    });

    // Scrolling the table closes any open table-cell dropdown (position goes stale)
    this._$editor.on(`scroll${this.ns}`, '.nsd-table-scroll', function () {
      self._$editor.find('.nsd-tag-dropdown:visible').hide();
    });
    // Scrolling the fields area (only the fields scroll) also closes viewport-fixed dropdowns
    this._$editor.on(`scroll${this.ns}`, '.nsd-editor-fields', function () {
      self._$editor.find('.nsd-tag-dropdown:visible').hide();
    });

    this._$backdrop.on('click', function () {
      self._requestClose();
    });

    // ESC closes the editor (with dirty protection) or dismisses a visible dropdown
    if (!this._editorEscHandler) {
      this._editorEscHandler = true;
      this.$(document).on(`keydown${this.ns}-esc`, function (e) {
        if (e.key === 'Escape' || e.keyCode === 27) {
          if (self._$editor && self._$editor.find('.nsd-tag-dropdown:visible').length) {
            self._$editor.find('.nsd-tag-dropdown:visible').hide();
            return;
          }
          if (self._$editor && self._$editor.is(':visible')) {
            self._requestClose();
          }
        }
      });
    }

    // Keep the modal centered on window resize
    if (!this._editorResizeHandler) {
      this._editorResizeHandler = true;
      this.$(window).on(`resize${this.ns}-editor`, function () {
        if (self._$editor && self._$editor.is(':visible')) self._centerEditor();
      });
    }

    // Drag the modal by its title bar (close button excluded); dropdowns close
    // because their fixed positions would go stale as the modal moves
    this._$editor.on(`mousedown${this.ns}`, '.nsd-editor-header', function (e) {
      if (e.button !== 0) return;
      if (self.$(e.target).closest('.nsd-editor-close').length) return;
      if (!self._$editor.is(':visible')) return;
      self._$editor.find('.nsd-tag-dropdown:visible').hide();
      self._editorDragState = {
        startX: e.clientX,
        startY: e.clientY,
        startLeft: parseFloat(self._$editor.css('left')) || 0,
        startTop: parseFloat(self._$editor.css('top')) || 0,
      };
      e.preventDefault(); // avoid text selection while dragging
    });
    if (!this._editorDragHandler) {
      this._editorDragHandler = true;
      this.$(document).on(`mousemove${this.ns}-editor-drag`, function (e) {
        const st = self._editorDragState;
        if (!st) return;
        self._$editor.css({
          left: `${st.startLeft + (e.clientX - st.startX)}px`,
          top: `${st.startTop + (e.clientY - st.startY)}px`,
        });
      });
      this.$(document).on(`mouseup${this.ns}-editor-drag`, function () {
        self._editorDragState = null;
      });
    }

    // ---- Editor-level behaviors (delegated, bound once) ----

    // Single-select: click display area to toggle dropdown
    this._$editor.on('click', '.nsd-single-select .nsd-tag-input', function () {
      const $wrapper = self.$(this).closest('.nsd-tag-input-wrapper');
      const $dropdown = $wrapper.find('.nsd-tag-dropdown');
      self._$editor.find('.nsd-tag-dropdown').not($dropdown).hide();
      const $search = $dropdown.find('.nsd-tag-search');
      $dropdown.toggle();
      if ($dropdown.is(':visible')) {
        // Position the dropdown (downward by default, flip up on the editor
        // popup's bottom edge), clamped within the popup. Fixed positioning
        // escapes scroll/clip containers, so opening never adds a scrollbar or
        // shifts the field layout.
        self._positionDropdown($wrapper, $dropdown);
        $search.focus();
        $dropdown.find('.nsd-tag-option').show();
      }
    });

    // Single-select: option click selects (disabled rows are rejected; the
    // label is read from data-label so the hint glyph never leaks into it)
    this._$editor.on('click', '.nsd-single-select .nsd-tag-option', function () {
      const $option = self.$(this);
      if ($option.hasClass('disabled')) return; // disabled option can't be picked
      const val = $option.data('val');
      const label = $option.data('label') || $option.text();
      const $wrapper = $option.closest('.nsd-tag-input-wrapper');
      const $hidden = $wrapper.find('.nsd-select-value');
      if (String($hidden.val()) !== String(val)) {
        $hidden.val(val).trigger('change');
      }
      $wrapper.find('.nsd-select-label').text(label);
      $wrapper.find('.nsd-tag-option').removeClass('selected');
      $option.addClass('selected');
      $wrapper.find('.nsd-tag-dropdown').hide();
      // A LIVE inline cell's commit runs synchronously inside the change above and
      // may have rejected or replaced the pick; only then is its display re-synced
      // from the committed value. An accepted pick, and every ordinary active-row
      // cell, keep the legacy display path above untouched.
      if (self._isInlineCellControl($wrapper)) {
        if (String($hidden.val()) !== String(val)) self._syncSelectValue($wrapper, $hidden.val());
      } else if ($wrapper.closest('.nsd-table-row').hasClass('active')) {
        // An active-row pick runs the live column sequence inside the change above:
        // it may have rejected the pick or a column callback may have replaced it,
        // so the label is painted from the value that will commit.
        self._syncSelectValue($wrapper, $hidden.val());
      }
    });

    // Single-select: search filter in dropdown
    this._$editor.on('input', '.nsd-single-select .nsd-tag-search', function () {
      const $input = self.$(this);
      const $dropdown = $input.closest('.nsd-tag-dropdown');
      const q = $input.val().toLowerCase();
      $dropdown.find('.nsd-tag-option').each(function () {
        self.$(this).toggle((self.$(this).data('label') || self.$(this).text()).toLowerCase().indexOf(q) !== -1);
      });
    });

    // ---- Generic field-change dispatch (editor) ----
    // Every user edit flows through _onUserFieldChange: normalize + store the
    // value, auto re-resolve dependent options (with stale pruning), refresh
    // summaries, then fire the field's declared onChange.
    // Single-select (incl. machine) picks write the hidden .nsd-select-value
    // and fire `change` on it (see the single-select option-click handler).
    this._$editor.on(`change${this.ns}-field`, '.nsd-select-value[data-field-name]', function () {
      const $hidden = self.$(this);
      const fieldName = $hidden.data('field-name');
      if (fieldName) self._onUserFieldChange(fieldName, $hidden.val());
    });
    // Multi-select chips: the wrapper fires the custom `fieldchange` event after
    // a chip add/remove syncs the hidden value (see _initTagInputs).
    this._$editor.on(`fieldchange${this.ns}-field`, '.nsd-tag-input-wrapper[data-field-name]', function () {
      const $wrapper = self.$(this);
      const fieldName = $wrapper.data('field-name');
      if (!fieldName) return;
      let vals = [];
      try {
        vals = JSON.parse($wrapper.find('.nsd-tag-value').val() || '[]');
      } catch (e) {
        vals = [];
      }
      self._onUserFieldChange(fieldName, vals);
    });
    // text / textarea / number / date / datetime: commit-time (change/blur).
    this._$editor.on(
      `change${this.ns}-field`,
      'input.nsd-editor-field[data-field-name], textarea.nsd-editor-field[data-field-name]',
      function () {
        const fieldName = self.$(this).data('field-name');
        if (fieldName) self._onUserFieldChange(fieldName, self.$(this).val());
      }
    );
    // checkbox
    this._$editor.on(`change${this.ns}-field`, '.nsd-checkbox-input[data-field-name]', function () {
      const fieldName = self.$(this).data('field-name');
      if (fieldName) self._onUserFieldChange(fieldName, self.$(this).prop('checked'));
    });
    // checkbox-group (committed values; data-max cap enforcement above)
    this._$editor.on(`change${this.ns}-field`, '.nsd-cb-group-item', function () {
      const $group = self.$(this).closest('.nsd-checkbox-group');
      const fieldName = $group.data('field-name');
      if (!fieldName) return;
      const vals = [];
      $group.find('.nsd-cb-group-item:checked').each(function () {
        vals.push(self.$(this).data('val'));
      });
      self._onUserFieldChange(fieldName, vals);
    });

    // Format number fields on blur, show raw on focus
    this._$editor.on('focus', '.nsd-number-field', function () {
      const $input = self.$(this);
      const raw = $input.val().replace(/,/g, '');
      $input.val(raw);
      // Focusing only strips grouping commas - that is not an edit, so a cell's
      // accepted baseline follows the stripped text (the Enter fallback compares
      // against it).
      if ($input.closest('.nsd-table-cell').length) $input.data('nsdCellBaseline', raw);
    });

    this._$editor.on('blur', '.nsd-number-field', function () {
      const $input = self.$(this);
      const raw = $input.val();
      if (raw === '' || raw == null) {
        $input.val('');
        return;
      }
      const numType = $input.attr('data-numtype') || 'decimal';
      const field = numType === 'currency' ? { decimalPlaces: $input.attr('data-decimal-places') } : null;
      const parsed = self._parseNumber(raw, numType, field);
      $input.val(parsed === '' ? '' : self._formatNumber(parsed, numType, field));
    });

    // Format time fields on blur (decimal hours or HH:MM am/pm -> display)
    this._$editor.on('blur', '.nsd-time-field', function () {
      const $input = self.$(this);
      const raw = $input.val();
      if (raw === '' || raw == null) {
        $input.val('');
        return;
      }
      const field = self._timeFieldFromInput($input);
      const parsed = self._parseTime(raw, field);
      $input.val(parsed === '' ? '' : self._formatTime(parsed, field));
    });

    // Table search (literal `search: true`): filter the rows on every keystroke. The
    // input is a sibling BEFORE the bordered table container, so the field is resolved
    // forward from it.
    this._$editor.on(`input${this.ns}`, '.nsd-table-search', function () {
      const $field = self.$(this).nextAll('.nsd-table-field').first();
      if (!$field.length) return;
      if (!self._tableModes(self._getLayoutField($field.attr('data-field-name'))).search) return;
      self._applyTableFilter($field);
    });

    // Enter commits a live text / number / date cell where a browser does not fire
    // `change` on Enter (the run is idempotent: an unchanged value does nothing,
    // and a native change that follows finds an equal value). A live textarea
    // keeps its normal Enter (newline) and commits on blur / change. An Enter that
    // confirms an IME composition is not a commit, and neither is one in a cell
    // whose control still shows its rendered value (a column defaultValue
    // included) - that would publish and dirty a dialog nobody edited.
    this._$editor.on('keydown', '.nsd-table-cell input, .nsd-table-cell textarea', function (e) {
      if (e.key !== 'Enter' && e.keyCode !== 13) return;
      const original = e.originalEvent || null;
      if (e.isComposing === true || (original && original.isComposing === true) || e.keyCode === 229) return;
      const $el = self.$(this);
      if ($el.is('textarea')) return;
      if (self._isInlineCellControl($el)) {
        if (!self._isInlineCellEdited($el)) return;
        self._commitTableCellInline($el);
        return;
      }
      // A cell of an active click-to-edit row runs the live column sequence (the
      // helper ignores every other row).
      self._liveColumnCellChange($el);
    });

    // Live per-cell table validation: a column's validate runs the moment a cell
    // is edited (not just on OK). Invalid edits silently revert + flag the row.
    // A live cell of an inline table auto-commits instead (its own commit runs
    // the same validation first); a cell of an active row also runs that column's
    // onChange live, while the row itself stays uncommitted until OK.
    this._$editor.on('change', '.nsd-table-cell input, .nsd-table-cell select, .nsd-table-cell textarea', function () {
      const $el = self.$(this);
      if (self._isInlineCellControl($el)) self._commitTableCellInline($el);
      else if ($el.closest('.nsd-table-row').hasClass('active')) self._liveColumnCellChange($el);
      else self._validateTableCellLive($el);
    });
  };

  /**
   * Open the modal editor. The formLayout is declared by the caller at the
   * call site; each field descriptor supports the standard rendering keys plus
   * the generic binding keys:
   *   options:   ({getValue}) => [...] - resolved at editor open and
   *              afterwards ONLY when a declared onChange calls
   *              reloadOptions('<field>') - no automatic re-resolve.
   *              Filtering is plain logic inside the function closing over
   *              the outer host/context and reading live values via
   *              getValue('field').
   *   A reloadOptions rebuild always clears the field's selection first
   *              ('' for select/machine, [] for multi-select) - a changed
   *              dependency empties the field, cascading through triggers.
   *   onChange:  (ctx) => void - fires on user edits AND on effective setValue
   *              cascades (once per field per gesture; cycles cut by the visited
   *              set). ctx = { name, value, getValue(name),
   *              setValue(name, value, { ignoreFieldChange }), reloadOptions(name) }.
   *   summary:   (value, {getValue}) => [{ text, color }] | null - warning
   *              lines
   *              rendered below the field (first line visible, all lines on
   *              hover), refreshed on selection + options changes.
   *   Option metadata for select/multi-select dropdowns: entries may be
   *   { id, text, color?, disabled?, hint?: { text, color? } }; plain strings
   *   still work. hint drives the warn glyph + hover tooltip; disabled rows are
   *   unpickable; color is the option name's foreground.
   */
  EntryDialog.prototype.openEditor = function (formLayout, data) {
    // formLayout is required - no built-in field maps (the editor structure is
    // declared by the caller at the call site). fields may be an array or a
    // function of the data (resolved below).
    if (!formLayout) throw new Error(`${MODULE_NAME}: formLayout is required`);
    if (typeof formLayout.fields !== 'function' && !Array.isArray(formLayout.fields)) {
      throw new Error(`${MODULE_NAME}: formLayout.fields must be an array or a function`);
    }
    // Disable the editor entirely while a save is in progress.
    if (this._saving) return;

    if (!data || typeof data !== 'object') return;

    this.buildEditor();
    this._currentData = data;
    this._dataId = data.id != null ? String(data.id) : '';
    this._activeFormLayout = formLayout;
    this._editorDirty = false;
    // In-editor values map: the single source of truth for options/summary/
    // onChange consumers (merged over the base data in _editorSnapshot).
    // Seeded from the data so the first render and the first edit agree.
    this._editorValues = {};
    this._snapshotCache = null;
    this._fieldChangeVisited = null;
    this._tableRollbackSnapshots = Object.create(null);
    this._tableSeedRows = Object.create(null);
    this._tableGuard = null;
    this._tableStagedRows = Object.create(null);
    this._tablePendingSelection = Object.create(null);
    this._liveColumnDraft = Object.create(null);
    this._inlinePublication = false;
    const seedFields = Array.isArray(formLayout.fields) ? formLayout.fields : [];
    seedFields.forEach(function (f) {
      if (!f || f.name == null) return;
      if (data[f.name] === undefined) return;
      // A selection-effective table's baseline carries no flags and no blank
      // rows - the same representation it publishes - so the first publication
      // after opening cannot look like a change.
      if (f.type === 'table' && this._tableModes(f).selectable) {
        this._editorValues[f.name] = this._neutralTableRows(data[f.name]);
        // A pre-mount read by a column resolver keeps seeing the raw seed.
        this._tableSeedRows[f.name] = Array.isArray(data[f.name]) ? data[f.name].slice() : [];
      } else {
        this._editorValues[f.name] = data[f.name];
      }
    }, this);

    // Action buttons: the caller declares the full set via create(); when none
    // are supplied the actions bar stays empty and the dialog is exited only
    // via header X / ESC / backdrop (all discarding).
    const self = this;
    const $actions = this._$editor.find('.nsd-editor-actions');
    $actions.find('.nsd-custom-btn').remove(); // clear stale buttons so reopens never duplicate
    if (Array.isArray(this._buttons) && this._buttons.length) {
      this._buttons.forEach(function (def) {
        const $b = self
          .$('<button type="button" class="nsd-btn nsd-custom-btn"></button>')
          .text(def.label == null ? '' : String(def.label))
          .addClass(def.primary === true ? 'nsd-btn-primary' : 'nsd-btn-secondary');
        const bg = def.color != null && def.color !== '' ? sanitizeColor(def.color) : '';
        const fg = def.textColor != null && def.textColor !== '' ? sanitizeColor(def.textColor) : '';
        if (bg) $b.css('background', bg);
        if (fg) $b.css('color', fg);
        $b.on('click', function (e) {
          e.stopPropagation();
          self._handleCustomAction(def);
        });
        $actions.append($b);
      });
    }

    const title = this._title == null ? '' : String(this._title);
    this._$editor.find('.nsd-editor-title').text(title);

    const fieldsContainer = this._$editor.find('.nsd-editor-fields');
    fieldsContainer.empty().css('display', 'flex').css('flex-wrap', 'wrap');
    // Reserve the scrollbar width symmetrically so the fixed-px grid keeps its
    // full numCols*EDITOR_COLUMN_WIDTH content in every scroll state (never
    // wraps) and stays visually centered. border-box keeps the content-box math
    // correct even under an ambient global box-sizing reset.
    const sb = measureScrollbarWidth();
    const numCols = formLayout.columns || DEFAULT_GRID_COLUMNS;
    const gridWidth = numCols * EDITOR_COLUMN_WIDTH;
    fieldsContainer.css({
      boxSizing: 'border-box',
      width: `${gridWidth + 3 * sb}px`,
      paddingLeft: `${sb}px`,
      paddingRight: `${sb}px`,
    });
    // Mirror the grid's content box on the action bar so its right edge always
    // lands on the right edge of a full-width field input (gridWidth + sb -
    // FIELD_COLUMN_PADDING from the editor's left edge), whatever the column
    // count or scrollbar state. The bar stays narrower than the fields
    // container (2sb vs 3sb), so it never widens the editor.
    $actions.css({
      boxSizing: 'border-box',
      width: `${gridWidth + 2 * sb}px`,
      paddingLeft: `${sb}px`,
      paddingRight: `${sb + FIELD_COLUMN_PADDING}px`,
    });

    // Render the declared fields, then wire tag inputs (function-options fields
    // resolve once against the opened snapshot; later rebuilds are consumer-
    // declared via ctx.reloadOptions).
    this._renderFormFields(fieldsContainer, formLayout, data);
    this._initTagInputs(this._$editor);

    // The select-all checkbox and the search filter read the mounted rows.
    this._$editor.find('.nsd-table-field').each(function () {
      self._applyTableFilter(self.$(this));
    });

    this._centerEditor();
  };

  EntryDialog.prototype.closeEditor = function () {
    if (this._$editor) {
      this._$editor.find('.nsd-tag-dropdown:visible').hide();
      this._$editor.hide();
    }
    if (this._$backdrop) this._$backdrop.hide();
    this._dataId = null;
    this._currentData = null;
    this._activeFormLayout = null;
    this._editorDirty = false;
    this._editorValues = {};
    this._snapshotCache = null;
    this._fieldChangeVisited = null;
    this._liveColumnDraft = Object.create(null);
  };

  /**
   * Close the modal editor, prompting to discard when there are unsaved
   * changes. Every entry point (title-bar X, backdrop, ESC) reports an
   * unwritten discard as success(null, {}).
   */
  EntryDialog.prototype._requestClose = function () {
    if (this._editorDirty) {
      if (!window.confirm('Discard unsaved changes?')) return; // stay open
    }
    this._pendingResult = [null, {}];
    this.closeEditor();
  };

  /**
   * Center the editor modal over the dimmed backdrop, clamped to the viewport.
   */
  EntryDialog.prototype._centerEditor = function () {
    if (!this._$editor) return;
    this._$editor.css({ display: 'flex', left: 0, top: 0 });
    const w = this._$editor.outerWidth() || 400;
    const h = this._$editor.outerHeight() || 350;
    const left = Math.max(10, Math.round((window.innerWidth - w) / 2));
    const top = Math.max(10, Math.round((window.innerHeight - h) / 2));
    this._$editor.css({ left: `${left}px`, top: `${top}px` });
    if (this._$backdrop) this._$backdrop.css('display', 'block');
  };

  // Remove the modal DOM and the namespaced document/window handlers so repeated
  // create() calls never leak handlers. Safe to call more than once.
  EntryDialog.prototype._teardown = function () {
    if (this._torn) return;
    this._torn = true;
    const $ = this.$;
    $(document).off(`keydown${this.ns}-esc`);
    $(window).off(`resize${this.ns}-editor`);
    $(document).off(`mousemove${this.ns}-editor-drag`).off(`mouseup${this.ns}-editor-drag`);
    $(document).off(`mousedown${this.ns}-tag`);
    if (this._$editor) {
      this._$editor.remove();
      this._$editor = null;
    }
    if (this._$backdrop) {
      this._$backdrop.remove();
      this._$backdrop = null;
    }
    if (this.$warnTooltip) {
      this.$warnTooltip.remove();
      this.$warnTooltip = null;
    }
    this._pendingResult = null;
  };

  /**
   * Render a formLayout's field HTML into $container (the declared structure
   * is consumed here).
   */
  EntryDialog.prototype._renderFormFields = function ($container, formLayout, data) {
    const self = this;
    const numColumns = formLayout.columns || DEFAULT_GRID_COLUMNS;
    const isView = formLayout.view === true;
    let fieldsConfig = Array.isArray(formLayout.fields) ? formLayout.fields : [];

    for (let i = 0; i < fieldsConfig.length; i++) {
      let field = fieldsConfig[i];
      if (typeof field === 'string') field = { name: field, label: field, type: 'text' };

      const ctx = this._buildCtx();
      const visible = field.visible == null ? true : this._resolveProp(field.visible, ctx);
      const isReadonly = this._resolveProp(field.readonly, ctx) === true || isView;
      const required = this._resolveProp(field.required, ctx) === true;

      let fieldName = field.name || '';
      let label = field.label || fieldName;
      let defaultVal = this._resolveProp(field.defaultValue, ctx);
      let value = data[fieldName] != null ? data[fieldName] : defaultVal != null ? defaultVal : '';
      let colspan = Math.min(this._resolveProp(field.colspan, ctx) ?? (field.colspan || 1), numColumns);
      let breakBefore = this._resolveProp(field.break, ctx) === true;
      let wrapperStyle = `width:${colspan * EDITOR_COLUMN_WIDTH}px;box-sizing:border-box;padding:0 ${FIELD_COLUMN_PADDING}px;position:relative;min-width:0;flex-shrink:1;${visible ? '' : 'display:none;'}`;

      // A table with a literal `search: true` lays its label and search box out on
      // one row via .nsd-field-has-search. Every other field emits the plain wrapper.
      const hasTableSearch = field.type === 'table' && this._tableModes(field).search;

      // Force a new row in the flex-wrap container (clear:left does nothing on flex items)
      let fieldHtml = breakBefore ? '<div class="nsd-editor-row-break"></div>' : '';
      fieldHtml += `
        <div class="nsd-field-col" style="${wrapperStyle}">
          <div${hasTableSearch ? ' class="nsd-field-has-search"' : ''} style="margin-bottom:8px;">
            <label class="nsd-editor-label">${escapeHtml(label)}${required && !isReadonly ? ' <span class="nsd-field-required">*</span>' : ''}</label>`;

      if (field.type === 'select') {
        let options = field.options;
        if (typeof options === 'function') options = options({ getValue: (n) => self.getValue(n) });
        if (!options) options = [];
        // Find display text for current selection
        let displayText = value != null ? String(value) : '';
        for (let oi = 0; oi < options.length; oi++) {
          const normalized = this._normalizeOption(options[oi]);
          if (String(value) === normalized.val) {
            displayText = normalized.text;
            break;
          }
        }
        if (isReadonly) {
          // Read-only select: static text (span), same as other simple fields
          fieldHtml += `<span class="nsd-field-readonly nsd-select-label" data-field-name="${escapeHtml(fieldName)}" data-field-type="${escapeHtml(field.type)}">${displayText !== '' && displayText != null ? escapeHtml(displayText) : '&nbsp;'}</span>`;
        } else {
          fieldHtml += `
            <div class="nsd-tag-input-wrapper nsd-single-select" data-field-name="${escapeHtml(fieldName)}" data-field-type="${escapeHtml(field.type)}">
              <input type="hidden" class="nsd-select-value" data-field-name="${escapeHtml(fieldName)}" data-field-type="${escapeHtml(field.type)}" value="${escapeHtml(value)}">
              <div class="nsd-tag-input" tabindex="0">
                <span class="nsd-select-label">${escapeHtml(displayText)}</span>
              </div>
              <div class="nsd-tag-dropdown" style="display:none;">`;
          fieldHtml += `<input type="text" class="nsd-tag-search" placeholder="Search..." style="width:100%;padding:6px 8px;font-size:12px;border:none;border-bottom:1px solid var(--border);box-sizing:border-box;outline:none;background:transparent;">`;
          if (options.length === 0) {
            fieldHtml += '<div class="nsd-tag-no-results">No options available.</div>';
          }
          for (let oi = 0; oi < options.length; oi++) {
            const normalized = this._normalizeOption(options[oi]);
            const selected = String(value) === normalized.val ? ' selected' : '';
            fieldHtml += this._buildOptionRowHtml(options[oi], normalized.val, normalized.text, selected);
          }
          fieldHtml += `</div></div>`;
        }
      } else if (field.type === 'multi-select') {
        // Multi-select chips + dropdown. Option metadata (disabled / color /
        // hint tooltip) and any availability semantics are declared by the
        // consumer's own options/summary functions on the field descriptor; the
        // plugin only renders + dispatches.
        let mOpts = field.options;
        if (typeof mOpts === 'function') mOpts = mOpts({ getValue: (n) => self.getValue(n) });
        if (!mOpts) mOpts = [];
        let valArr = Array.isArray(value) ? value : value ? [value] : [];
        let jsonStr = JSON.stringify(valArr)
          .replace(/'/g, '&#39;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;');
        if (isReadonly) {
          // Read-only multi-select: chips only - no hidden value, placeholder, dropdown, or summary
          fieldHtml += `<span class="nsd-field-readonly nsd-select-label" data-field-name="${escapeHtml(fieldName)}" data-field-type="${escapeHtml(field.type)}">`;
          let chipCount = 0;
          for (let mi = 0; mi < mOpts.length; mi++) {
            const normalized = this._normalizeOption(mOpts[mi]);
            if (valArr.indexOf(normalized.val) !== -1) {
              fieldHtml += `<span class="nsd-tag-chip" data-val="${escapeHtml(normalized.val)}"><span class="nsd-tag-chip-text">${escapeHtml(normalized.text)}</span></span>`;
              chipCount++;
            }
          }
          // Keep the field footprint when there are no selected chips
          if (chipCount === 0) fieldHtml += `&nbsp;`;
          fieldHtml += `</span>`;
        } else {
          fieldHtml += `
            <div class="nsd-tag-input-wrapper" data-field-name="${escapeHtml(fieldName)}" data-field-type="${escapeHtml(field.type)}">
              <input type="hidden" class="nsd-tag-value" data-field-type="${escapeHtml(field.type)}" value="${jsonStr}">
              <div class="nsd-tag-input" tabindex="0">`;
          for (let mi = 0; mi < mOpts.length; mi++) {
            const normalized = this._normalizeOption(mOpts[mi]);
            if (valArr.indexOf(normalized.val) !== -1) {
              fieldHtml += `<span class="nsd-tag-chip" data-val="${escapeHtml(normalized.val)}"><span class="nsd-tag-chip-text">${escapeHtml(normalized.text)}</span><span class="nsd-tag-chip-remove" role="button" tabindex="0" title="Remove" aria-label="Remove">${CLOSE_ICO_SVG}</span></span>`;
            }
          }
          fieldHtml += `
              <span class="nsd-tag-placeholder" style="${valArr.length > 0 ? 'display:none;' : ''}">Click to select...</span>
            </div>
            <div class="nsd-tag-dropdown" style="display:none;">`;
          for (let mi = 0; mi < mOpts.length; mi++) {
            const normalized = this._normalizeOption(mOpts[mi]);
            const mSelected = valArr.indexOf(normalized.val) !== -1;
            fieldHtml += this._buildOptionRowHtml(mOpts[mi], normalized.val, normalized.text, mSelected);
          }
          if (mOpts.length === 0) {
            fieldHtml += '<div class="nsd-tag-no-results">No options available.</div>';
          }
          fieldHtml += `</div></div>`;
        }
      } else if (this._isNumericType(field.type)) {
        const numType = field.type;
        const displayVal = this._formatNumber(value, numType, field);
        const inputMode = numType === 'integer' ? 'numeric' : 'decimal';
        const numTypeAttr = ` data-numtype="${escapeHtml(numType)}"`;
        const placesAttr = numType === 'currency' ? ` data-decimal-places="${this._decimalPlaces(field)}"` : '';
        if (isReadonly) {
          // Read-only numeric: static text (span) of the formatted value
          fieldHtml += `<span class="nsd-field-readonly nsd-select-label" data-field-name="${escapeHtml(fieldName)}">${displayVal !== '' ? escapeHtml(displayVal) : '&nbsp;'}</span>`;
        } else {
          fieldHtml += `<input type="text" inputmode="${inputMode}" class="nsd-editor-field nsd-number-field" data-field-name="${escapeHtml(fieldName)}"${numTypeAttr}${placesAttr}${field.maxlength != null ? ` maxlength="${escapeHtml(String(field.maxlength))}"` : ''} value="${escapeHtml(displayVal)}" style="width:100%;padding:4px 6px;border:1px solid var(--border);border-radius:4px;font-size:12px;box-sizing:border-box;">`;
        }
      } else if (field.type === 'time') {
        const displayTime = this._formatTime(value, field);
        if (isReadonly) {
          fieldHtml += `<span class="nsd-field-readonly nsd-select-label" data-field-name="${escapeHtml(fieldName)}">${displayTime !== '' ? escapeHtml(displayTime) : '&nbsp;'}</span>`;
        } else {
          fieldHtml += `<input type="text" class="nsd-editor-field nsd-time-field" data-field-name="${escapeHtml(fieldName)}" data-field-type="${escapeHtml(field.type)}"${field.maxlength != null ? ` maxlength="${escapeHtml(String(field.maxlength))}"` : ''} value="${escapeHtml(displayTime)}" style="width:100%;padding:4px 6px;border:1px solid var(--border);border-radius:4px;font-size:12px;box-sizing:border-box;">`;
        }
      } else if (field.type === 'date' || field.type === 'datetime') {
        const isDateTime = field.type !== 'date';
        const dateVal = value != null && value !== '' ? parseZoneDate(value) : null;
        const validDate = dateVal && !isNaN(dateVal.getTime());
        const inputVal = validDate ? (isDateTime ? this._toDatetimeLocal(dateVal) : toLocalDateStr(dateVal)) : '';
        if (isReadonly) {
          // Read-only date/datetime: readable static text, &nbsp; keeps the footprint
          const displayDate = validDate ? this.formatDate(dateVal, field.format, { showTime: isDateTime }) : '';
          fieldHtml += `<span class="nsd-field-readonly nsd-select-label" data-field-name="${escapeHtml(fieldName)}">${displayDate !== '' ? escapeHtml(displayDate) : '&nbsp;'}</span>`;
        } else {
          fieldHtml += `<div class="nsd-date-wrapper"><input type="${isDateTime ? 'datetime-local' : 'date'}" class="nsd-editor-field" data-field-name="${escapeHtml(fieldName)}" data-field-type="${escapeHtml(field.type)}" value="${escapeHtml(inputVal)}" style="padding:4px 6px;border:1px solid var(--border);border-radius:4px;font-size:12px;box-sizing:border-box;">${this._dateIconSvg()}</div>`;
        }
      } else if (field.type === 'textarea') {
        if (isReadonly) {
          // Read-only textarea: static text (span) of the value
          fieldHtml += `<span class="nsd-field-readonly nsd-select-label" data-field-name="${escapeHtml(fieldName)}">${value !== '' && value != null ? escapeHtml(value) : '&nbsp;'}</span>`;
        } else {
          fieldHtml += `<textarea class="nsd-editor-field" data-field-name="${escapeHtml(fieldName)}"${field.maxlength != null ? ` maxlength="${escapeHtml(String(field.maxlength))}"` : ''} style="width:100%;min-height:60px;padding:4px 6px;border:1px solid var(--border);border-radius:4px;font-size:12px;box-sizing:border-box;resize:vertical;">${escapeHtml(value)}</textarea>`;
        }
      } else if (field.type === 'checkbox') {
        const checked = value === true || value === 1 || value === '1' || value === 'true' || value === 'T';
        if (isReadonly) {
          // Read-only checkbox: static check glyph
          fieldHtml += `<span class="nsd-field-readonly nsd-cg-item" data-field-name="${escapeHtml(fieldName)}">${checked ? CHK_ICO_SVG : UNCHK_ICO_SVG}${escapeHtml(field.checkboxLabel || '')}</span>`;
        } else {
          fieldHtml += `<label class="nsd-checkbox"><input type="checkbox" class="nsd-checkbox-input" data-field-name="${escapeHtml(fieldName)}"${checked ? ' checked' : ''}> <span>${escapeHtml(field.checkboxLabel || '')}</span></label>`;
        }
      } else if (field.type === 'checkbox-group') {
        let cgOpts = field.options;
        if (typeof cgOpts === 'function') cgOpts = cgOpts(data);
        if (!cgOpts) cgOpts = [];
        const selArr = (Array.isArray(value) ? value : value != null ? [value] : []).map(String);
        if (isReadonly) {
          // Read-only checkbox group: static check glyphs per option
          fieldHtml += `<span class="nsd-field-readonly nsd-select-label" data-field-name="${escapeHtml(fieldName)}">`;
          let marked = 0;
          for (let oi = 0; oi < cgOpts.length; oi++) {
            const opt = cgOpts[oi];
            const oVal = String(typeof opt === 'string' ? opt : opt.id || opt.value);
            const oText = typeof opt === 'string' ? opt : opt.name || opt.text || opt.id || opt.value;
            const isSel = selArr.indexOf(oVal) !== -1;
            fieldHtml += `<span class="nsd-cg-item">${isSel ? CHK_ICO_SVG : UNCHK_ICO_SVG}${escapeHtml(oText)}</span>`;
            if (isSel) marked++;
          }
          if (marked === 0) fieldHtml += '&nbsp;';
          fieldHtml += `</span>`;
        } else {
          const groupMax = field.max != null && Number(field.max) > 0 ? Number(field.max) : '';
          fieldHtml += `<div class="nsd-checkbox-group" data-field-name="${escapeHtml(fieldName)}" data-max="${escapeHtml(String(groupMax))}">`;
          for (let oi = 0; oi < cgOpts.length; oi++) {
            const opt = cgOpts[oi];
            const oVal = String(typeof opt === 'string' ? opt : opt.id || opt.value);
            const oText = typeof opt === 'string' ? opt : opt.name || opt.text || opt.id || opt.value;
            const isSel = selArr.indexOf(oVal) !== -1;
            fieldHtml += `<label class="nsd-checkbox"><input type="checkbox" class="nsd-cb-group-item" data-field-name="${escapeHtml(fieldName)}" data-val="${escapeHtml(oVal)}"${isSel ? ' checked' : ''}> <span>${escapeHtml(oText)}</span></label>`;
          }
          fieldHtml += `</div>`;
        }
      } else if (field.type === 'table') {
        // Generic row-editor for an array-of-objects value (a sub-list).
        const tableCols = Array.isArray(field.columns) ? field.columns : [];
        const isTableReadonly = field.readonly === true || isView;
        const tableMode = this._tableModes(field);
        const tableWidthStyle = field.width != null ? `width:${Number(field.width)}px;` : 'width:100%;';
        const rowsArr = Array.isArray(value) ? value : [];
        // A table with a live inline column opts into the header/control alignment rules
        // (.nsd-table-inline). Every other table keeps its exact markup and CSS.
        const isInlineTable = this._hasInlineColumn(tableMode, tableCols);
        const tableClass = `nsd-table-field${isTableReadonly ? ' nsd-table-readonly' : ''}${isInlineTable ? ' nsd-table-inline' : ''}`;
        let tableHtml = `<div class="${tableClass}" data-field-name="${escapeHtml(fieldName)}" data-field-type="table" style="${tableWidthStyle}box-sizing:border-box;">`;
        const scrollMinCss = field.minHeight != null ? `min-height:${Number(field.minHeight)}px;` : '';
        const scrollMaxCss = field.maxHeight != null ? `max-height:${Number(field.maxHeight)}px;overflow-y:auto;` : '';
        const scrollStyle = scrollMinCss || scrollMaxCss ? ` style="${scrollMinCss}${scrollMaxCss}"` : '';
        tableHtml += `<div class="nsd-table-scroll"${scrollStyle}>`;
        // An inline table's header row carries the same width total as the body rows
        // (`width:max(100%, colsTotal)`), so its band never ends early when every column
        // has a literal width. The total uses the same expression as the header cells'
        // own flex basis below. Ordinary tables emit exactly the previous header markup.
        let headerWidthStyle = '';
        if (isInlineTable) {
          let headerColsTotal = tableMode.selectable ? TABLE_SELECT_COLUMN_WIDTH : 0;
          for (let ci = 0; ci < tableCols.length; ci++) {
            const hcol = tableCols[ci];
            const colVisible = hcol.visible == null ? true : this._resolveProp(hcol.visible, this._buildCtx());
            if (!colVisible) continue;
            headerColsTotal += hcol.width != null ? Number(hcol.width) : TABLE_COLUMN_MIN_WIDTH;
          }
          headerWidthStyle = ` style="width:max(100%,${headerColsTotal}px);"`;
        }
        // Header (sticky within the scroll container)
        tableHtml += `
          <div class="nsd-table-header">
            <div class="nsd-table-row"${headerWidthStyle}>`;
        if (tableMode.selectable) {
          tableHtml += `<div class="nsd-table-cell nsd-table-select-cell"><input type="checkbox" class="nsd-table-select-all" title="Select all" aria-label="Select all"></div>`;
        }
        for (let ci = 0; ci < tableCols.length; ci++) {
          const hcol = tableCols[ci];
          const colCtx = this._buildCtx();
          const colVisible = hcol.visible == null ? true : this._resolveProp(hcol.visible, colCtx);
          if (!colVisible) continue;
          const colRequired = this._resolveProp(hcol.required, colCtx) === true;
          const headLabelHtml = `${escapeHtml(hcol.label || hcol.key)}${colRequired && !isTableReadonly ? ' <span class="nsd-field-required">*</span>' : ''}`;
          const hStyle =
            hcol.width != null
              ? `flex:0 0 ${Number(hcol.width)}px;`
              : `flex:1 1 0;min-width:${TABLE_COLUMN_MIN_WIDTH}px;`;
          tableHtml += `
            <div class="nsd-table-cell nsd-table-head" style="${hStyle}${this._isNumericType(hcol.type) ? 'text-align:right;' : ''}${hcol.type === 'checkbox' ? 'text-align:center;' : ''}">
              ${isInlineTable ? `<span class="nsd-table-head-label">${headLabelHtml}</span>` : headLabelHtml}
            </div>`;
        }
        tableHtml += `</div></div>`;
        // Rows
        tableHtml += `<div class="nsd-table-rows">`;
        if (rowsArr.length === 0 && (isTableReadonly || field.allowAdd === false)) {
          tableHtml += `<div class="nsd-table-empty">No records available.</div>`;
        }
        for (let ri = 0; ri < rowsArr.length; ri++) {
          tableHtml += this._buildTableRowHtml(tableCols, rowsArr[ri], field, false, ri);
        }
        tableHtml += `</div>`;
        if (tableMode.search) {
          tableHtml += `<div class="nsd-table-no-matches" style="display:none;">No matches.</div>`;
        }
        tableHtml += `</div>`;
        if (!isTableReadonly && field.allowAdd !== false) {
          tableHtml += `<div class="nsd-table-add-row">+ Add row</div>`;
        }
        tableHtml += `</div>`;
        // The search box is a SIBLING placed just before the bordered table container
        // (inside the field's label wrapper), so it sits above the table and survives
        // every row rebuild. Tables without `search` emit exactly the previous markup.
        if (tableMode.search) {
          fieldHtml += `<input type="text" class="nsd-table-search" placeholder="Search..." autocomplete="off">`;
        }
        fieldHtml += tableHtml;
      } else {
        if (isReadonly) {
          // Read-only text: static text (span) of the value
          fieldHtml += `<span class="nsd-field-readonly nsd-select-label" data-field-name="${escapeHtml(fieldName)}">${value !== '' && value != null ? escapeHtml(value) : '&nbsp;'}</span>`;
        } else {
          fieldHtml += `<input type="text" class="nsd-editor-field" data-field-name="${escapeHtml(fieldName)}"${field.maxlength != null ? ` maxlength="${escapeHtml(String(field.maxlength))}"` : ''} value="${escapeHtml(value)}" style="width:100%;padding:4px 6px;border:1px solid var(--border);border-radius:4px;font-size:12px;box-sizing:border-box;">`;
        }
      }

      // field.summary hook: render warning lines INSIDE the label/control div,
      // directly below the control (first line visible, all lines in the hover
      // tooltip). Appending after the column close would make the summary a
      // flex sibling that renders beside the field and breaks the row.
      if (field.summary != null) {
        fieldHtml += this._renderSummaryHtml(field);
      }
      fieldHtml += `</div></div>`;
      $container.append(fieldHtml);
    }
  };

  /**
   * Render the field.summary hook output: warning lines { text, textcolor?,
   * hint?: { color?, textcolor? } }. The FIRST line is the visible summary
   * (its textcolor applied), all lines are joined with newlines into
   * data-summary-msg for the hover tooltip; data-summary-bg/data-summary-textcolor
   * hold the first line's hint colors for the tooltip. Returns '' when the hook
   * is absent, throws, or returns no lines.
   */
  /**
   * Resolve a field's `summary` hook into a normalized array of warning lines
   * ({ text, textcolor?, hint?: { color?, textcolor? } }) using the supplied
   * ctx. A string summary becomes a single line; an empty / non-array result
   * returns null. Shared by the render and refresh paths.
   */
  EntryDialog.prototype._resolveSummaryLines = function (field, ctx) {
    if (!field || field.summary == null) return null;
    const resolved = this._resolveProp(field.summary, ctx);
    let lines = null;
    if (typeof resolved === 'string') lines = [{ text: resolved }];
    else if (Array.isArray(resolved)) lines = resolved;
    else lines = null;
    if (!Array.isArray(lines) || lines.length === 0) return null;
    return lines;
  };

  EntryDialog.prototype._renderSummaryHtml = function (field) {
    if (!field) return '';
    const lines = this._resolveSummaryLines(field, this._buildCtx());
    if (!lines) return '';
    const text = lines[0] && lines[0].text != null ? String(lines[0].text) : '';
    if (!text) return '';
    const color = sanitizeColor((lines[0] && lines[0].textcolor) || '');
    const bg = sanitizeColor((lines[0] && lines[0].hint && lines[0].hint.color) || '');
    const textC = sanitizeColor((lines[0] && lines[0].hint && lines[0].hint.textcolor) || '');
    const fullMsg = lines
      .map(function (l) {
        return l && l.text != null ? String(l.text) : '';
      })
      .filter(Boolean)
      .join('\n');
    return `<div class="nsd-summary-warn nsd-field-summary" data-summary-for="${escapeHtml(field.name || '')}" data-summary-msg="${escapeHtml(fullMsg)}"${bg ? ` data-summary-bg="${bg}"` : ''}${textC ? ` data-summary-textcolor="${textC}"` : ''} style="${color ? `color:${color};` : ''}">&#x26A0; ${escapeHtml(text)}</div>`;
  };

  /**
   * Re-render an existing field.summary element (created by _renderSummaryHtml)
   * from the current editor snapshot + value. Used after selection changes and
   * after options rebuilds so the summary stays live.
   */
  EntryDialog.prototype._refreshFieldSummary = function (fieldName, value) {
    if (!this._$editor || fieldName == null) return;
    const self = this;
    let found = false;
    this._$editor.find('.nsd-field-summary').each(function () {
      if (self.$(this).data('summary-for') !== String(fieldName)) return;
      found = true;
      const $el = self.$(this);
      const field = self._getLayoutField(fieldName);
      if (!field || field.summary == null) {
        $el.remove();
        return;
      }
      const lines = self._resolveSummaryLines(field, self._buildCtx({ name: fieldName, value: value }));
      if (!lines) {
        $el.remove();
        return;
      }
      const text = lines[0] && lines[0].text != null ? String(lines[0].text) : '';
      if (!text) {
        $el.remove();
        return;
      }
      const color = sanitizeColor((lines[0] && lines[0].textcolor) || '');
      const bg = sanitizeColor((lines[0] && lines[0].hint && lines[0].hint.color) || '');
      const textC = sanitizeColor((lines[0] && lines[0].hint && lines[0].hint.textcolor) || '');
      const fullMsg = lines
        .map(function (l) {
          return l && l.text != null ? String(l.text) : '';
        })
        .filter(Boolean)
        .join('\n');
      // Update via jQuery .data() (not just .attr()) so the delegated tooltip
      // handler, which reads .data('summary-msg'), never sees a stale cached
      // value from first render.
      $el
        .text(`\u26A0 ${text}`)
        .css('color', color || '')
        .data('summary-msg', fullMsg)
        .data('summary-bg', bg)
        .data('summary-textcolor', textC)
        .show();
    });
    if (found) return;
    // No existing summary element for this field - create one if the hook now
    // yields warning lines (e.g. first time a dependency makes the summary
    // non-empty after a reload). Insert inside the label/control div, directly
    // below the control, matching _renderFormFields placement.
    const field = self._getLayoutField(fieldName);
    if (!field || field.summary == null) return;
    const html = self._renderSummaryHtml(field);
    if (!html) return;
    const $fieldEl = self._$editor
      .find('[data-field-name]')
      .filter(function () {
        return this.getAttribute('data-field-name') === String(fieldName);
      })
      .first();
    if ($fieldEl.length) {
      $fieldEl.after(html);
    } else {
      self._$editor.find('.nsd-editor-fields').append(html);
    }
  };

  EntryDialog.prototype._refreshFieldUi = function () {
    if (!this._$editor || !this._activeFormLayout) return;
    const fields = this._activeFormLayout.fields;
    if (!Array.isArray(fields)) return;
    const self = this;
    fields.forEach(function (field) {
      if (!field || !field.name) return;
      const ctx = self._buildCtx({ name: field.name, value: self.getValue(field.name) });
      const visible = field.visible == null ? true : self._resolveProp(field.visible, ctx);
      const $fieldEl = self._$editor
        .find('[data-field-name]')
        .filter(function () {
          return this.getAttribute('data-field-name') === String(field.name);
        })
        .first();
      let $wrapper = null;
      if ($fieldEl.length) {
        $wrapper = $fieldEl.closest('.nsd-field-col');
      }
      if ($wrapper && $wrapper.length) {
        if (!visible) $wrapper.hide();
        else $wrapper.show();
        const isReadonly = self._resolveProp(field.readonly, ctx) === true;
        // A table that opts into selection or inline cells keeps its own
        // controls usable regardless of the readonly dimming.
        const mode = field.type === 'table' ? self._tableModes(field) : null;
        const isLiveTable = !!mode && (mode.selectable || mode.inlineTable);
        if (isReadonly && !isLiveTable)
          $wrapper.find('input, select, textarea, .nsd-tag-input').css('pointer-events', 'none').css('opacity', '0.6');
        else $wrapper.find('input, select, textarea, .nsd-tag-input').css('pointer-events', '').css('opacity', '');
        // The table search box is always usable, whatever the table's props.
        self._tableSearchInput($fieldEl).css('pointer-events', '').css('opacity', '');
        const $label = $wrapper.find('.nsd-editor-label');
        if ($label.length) {
          const required = self._resolveProp(field.required, ctx) === true;
          let $star = $label.find('.nsd-field-required');
          if (required && !$star.length) $label.append(' <span class="nsd-field-required">*</span>');
          else if (!required && $star.length) $star.remove();
        }
      }
      // table columns visibility handled in table render; skip here
    });
  };

  /**
   * Resolve a field descriptor from the ACTIVE form layout, or null.
   */
  EntryDialog.prototype._getLayoutField = function (fieldName) {
    const layout = this._activeFormLayout;
    let fields = layout && Array.isArray(layout.fields) ? layout.fields : [];
    // Compare as strings: a DOM attribute read through jQuery's .data() coerces a
    // numeric-looking name ('123') to a number, and a descriptor lookup by that
    // number must still find the field.
    const name = fieldName == null ? null : String(fieldName);
    for (let i = 0; i < fields.length; i++) {
      if (fields[i] && fields[i].name != null && String(fields[i].name) === name) return fields[i];
    }
    return null;
  };

  /**
   * Render one dropdown option row for select/multi-select fields. Accepts a
   * plain string or an option object { id, text, color?, disabled?,
   * hint?: { text, color? } }. The hint drives the ⚠ glyph + is-conflict name
   * class and the delegated hover tooltip (data-hint-msg / data-hint-color);
   * disabled rows render .disabled and the toggle guard rejects them; color is
   * the option name's foreground (sanitized).
   */
  EntryDialog.prototype._buildOptionRowHtml = function (opt, optVal, optText, selected) {
    const meta = opt && typeof opt === 'object' ? opt : null;
    const disabled = !!meta && meta.disabled === true;
    const hint = meta && meta.hint && meta.hint.text ? meta.hint : null;
    const color = sanitizeColor(meta && meta.textcolor ? meta.textcolor : '');
    const hintColor = sanitizeColor(hint && hint.color ? hint.color : '');
    const hintTextColor = sanitizeColor(hint && hint.textcolor ? hint.textcolor : '');
    const cls = `${selected ? ' selected' : ''}${disabled ? ' disabled' : ''}${hint ? ' has-conflict' : ''}`;
    const hintAttr = hint
      ? ` data-hint-msg="${escapeHtml(hint.text)}"${hintColor ? ` data-hint-color="${hintColor}"` : ''}${hintTextColor ? ` data-hint-textcolor="${hintTextColor}"` : ''}`
      : '';
    const nameCls = hint ? ' is-conflict' : '';
    const colorStyle = color ? ` style="color:${color};"` : '';
    return `<div class="nsd-tag-option${cls}" data-val="${escapeHtml(optVal)}" data-label="${escapeHtml(optText)}"${hintAttr}><span class="nsd-tag-option-name${nameCls}"${colorStyle}>${escapeHtml(optText)}</span></div>`;
  };

  /**
   * Normalize one option entry into { val, text, meta }: strings pass through,
   * objects use id/value + name/text, meta keeps the object for metadata reads.
   */
  EntryDialog.prototype._normalizeOption = function (opt) {
    if (typeof opt === 'string' || typeof opt === 'number') {
      return { val: String(opt), text: String(opt), meta: null };
    }
    const val =
      opt != null && typeof opt === 'object'
        ? String(opt.id != null ? opt.id : opt.value != null ? opt.value : '')
        : '';
    const text =
      opt != null && typeof opt === 'object'
        ? String(
            opt.name != null
              ? opt.name
              : opt.text != null
                ? opt.text
                : opt.id != null
                  ? opt.id
                  : opt.value != null
                    ? opt.value
                    : ''
          )
        : String(opt);
    return { val: val, text: text, meta: opt && typeof opt === 'object' ? opt : null };
  };

  /**
   * Build one table-field row's HTML. `field` is the layout field descriptor
   * (carries readonly + columns); entry is the committed array element (null =
   * a new blank row). `active` renders the row as the editable line with an
   * OK/Cancel/Remove action row; otherwise the row is a read-only display.
   */
  EntryDialog.prototype._buildTableRowHtml = function (columns, entry, field, active, rowIndex) {
    const isTableReadonly =
      (field && this._resolveProp(field.readonly, this._buildCtx()) === true) ||
      (this._activeFormLayout && this._activeFormLayout.view === true);
    if (typeof active === 'number' && rowIndex === undefined) {
      rowIndex = active;
      active = false;
    }
    const isActive = active === true && !isTableReadonly;
    const mode = this._tableModes(field);
    let jsonStr = JSON.stringify(entry || {});
    // The committed row lives in an attribute, so an '&' must be escaped too -
    // otherwise a seed 'A &amp; B' decodes to 'A & B' and the first reload reports a
    // change. Only a table that ACTUALLY opted into a new option gets that: effective
    // selection, a real inline column, or search. A plain literal-readonly table (no
    // inline column, no search) keeps exactly its pre-feature attribute.
    const escapesAmpersand = mode.selectable || this._hasInlineColumn(mode, columns) || mode.search;
    if (escapesAmpersand) jsonStr = jsonStr.replace(/&/g, '&amp;');
    jsonStr = jsonStr
      .replace(/'/g, '&#39;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
    let colsTotal = 0;
    let cellsHtml = '';
    // Selection column: fixed width, counted into the row's width total so the
    // row border and the sticky header stay aligned.
    if (mode.selectable) {
      colsTotal += TABLE_SELECT_COLUMN_WIDTH;
      const checked = entry != null && entry.selected === true;
      cellsHtml += `<div class="nsd-table-cell nsd-table-select-cell"><input type="checkbox" class="nsd-table-row-select"${checked ? ' checked' : ''} title="Select row" aria-label="Select row"></div>`;
    }
    for (let ci = 0; ci < columns.length; ci++) {
      const col = columns[ci];
      const colCtxBase = this._buildCtx({
        table: field ? field.name : null,
        column: col.name,
        rowIndex: rowIndex,
        value: entry ? entry[this._colKey(col)] : null,
      });
      const colVisible = col.visible == null ? true : this._resolveProp(col.visible, colCtxBase);
      if (!colVisible) continue;
      let cellValue = entry != null ? entry[this._colKey(col)] : undefined;
      if (cellValue === undefined && col.defaultValue !== undefined) {
        const def = this._resolveProp(
          col.defaultValue,
          this._buildCtx({ table: field ? field.name : null, column: col.name, rowIndex: rowIndex })
        );
        if (def != null) cellValue = def;
      }
      const cellCtx = this._buildCtx({
        table: field ? field.name : null,
        column: col.name,
        rowIndex: rowIndex,
        value: cellValue,
      });
      const colWidth = this._resolveProp(col.width, cellCtx);
      const cellStyle =
        colWidth != null ? `flex:0 0 ${Number(colWidth)}px;` : `flex:1 1 0;min-width:${TABLE_COLUMN_MIN_WIDTH}px;`;
      colsTotal += col && colWidth != null ? Number(colWidth) : TABLE_COLUMN_MIN_WIDTH;
      cellsHtml += `<div class="nsd-table-cell" style="${cellStyle}">`;
      const colReadonly = this._resolveProp(col.readonly, cellCtx) === true;
      // Only an inline column of an inline table renders a live control; every
      // other non-active cell stays static.
      const isInlineCell = this._isInlineColumn(mode, col);
      cellsHtml += this._buildTableCellHtml(
        col,
        cellValue,
        isActive ? colReadonly : !isInlineCell,
        rowIndex,
        field ? field.name : null,
        isInlineCell
      );
      cellsHtml += `</div>`;
    }
    // The row spans the columns' total width (max with the container) so its
    // border and inner bands cover the full scrolled table, not just 100%
    let rowHtml = `<div class="nsd-table-row${isActive ? ' active' : ''}" style="width:max(100%,${colsTotal}px);"><input type="hidden" class="nsd-table-row-value" value="${jsonStr}"><div class="nsd-table-row-cells">${cellsHtml}</div>`;
    if (isActive) {
      rowHtml += `<div class="nsd-table-row-actions" style="width:max(100%,${colsTotal}px);"><div class="nsd-table-row-actions-box"><button type="button" class="nsd-btn nsd-btn-secondary nsd-table-row-ok">OK</button><button type="button" class="nsd-btn nsd-btn-secondary nsd-table-row-cancel">Cancel</button>`;
      // Remove only makes sense for rows with committed values; a never-committed
      // row is discarded via Cancel instead, and an allowAdd:false table has a
      // fixed row count (no Remove either)
      if (
        field.allowAdd !== false &&
        entry != null &&
        Object.keys(entry).some(function (k) {
          return entry[k] !== undefined && entry[k] !== '';
        })
      ) {
        rowHtml += `<button type="button" class="nsd-btn nsd-btn-secondary nsd-table-row-remove">Remove</button>`;
      }
      rowHtml += `</div></div>`;
    }
    rowHtml += `</div>`;
    return rowHtml;
  };

  /**
   * Build one table cell's HTML for a column type (select/number/text).
   * Readonly columns render static spans carrying data-val so Save still reads
   * the value back.
   */
  EntryDialog.prototype._buildTableCellHtml = function (col, cellValue, fieldReadonly, rowIndex, tableName, isInlineCell) {
    // Resolve the data key (key || name) once so every data-col-key below uses it.
    col = Object.assign({}, col);
    col.key = this._colKey(col);
    const colCtx = this._buildCtx({ table: tableName, column: col.name, rowIndex: rowIndex, value: cellValue });
    const colReadonly = this._resolveProp(col.readonly, colCtx) === true || fieldReadonly === true;
    const colType = col.type || 'text';
    const valStr = cellValue != null ? String(cellValue) : '';

    if (colType === 'select') {
      let opts = this._resolveProp(col.options, colCtx);
      if (!opts) opts = [];
      if (!Array.isArray(opts)) opts = [];
      // A blank option always leads the list so the value can be cleared
      let optsHtml = `<div class="nsd-tag-option${valStr === '' ? ' selected' : ''}" data-val="">&nbsp;</div>`;
      let display = valStr;
      for (let oi = 0; oi < opts.length; oi++) {
        const o = opts[oi];
        const oVal = typeof o === 'string' ? o : o.id || o.value;
        const oText = typeof o === 'string' ? o : o.name || o.text || o.id || o.value;
        optsHtml += this._buildOptionRowHtml(o, oVal, oText, valStr === String(oVal));
        if (valStr === String(oVal)) display = oText;
      }
      if (colReadonly) {
        return `<span class="nsd-table-static" data-col-key="${escapeHtml(col.key)}" data-val="${escapeHtml(valStr)}">${display !== '' && display != null ? escapeHtml(display) : '&nbsp;'}</span>`;
      }
      return `
        <div class="nsd-tag-input-wrapper nsd-single-select" data-col-key="${escapeHtml(col.key)}">
          <input type="hidden" class="nsd-select-value" data-col-key="${escapeHtml(col.key)}" value="${escapeHtml(valStr)}">
          <div class="nsd-tag-input" tabindex="0">
            <span class="nsd-select-label">${display !== '' && display != null ? escapeHtml(display) : '&nbsp;'}</span>
          </div>
          <div class="nsd-tag-dropdown" style="display:none;">
            <input type="text" class="nsd-tag-search" placeholder="Search..." style="width:100%;padding:6px 8px;font-size:12px;border:none;border-bottom:1px solid var(--border);box-sizing:border-box;outline:none;background:transparent;">
            ${optsHtml}
          </div>
        </div>`;
    }

    if (this._isNumericType(colType)) {
      const displayNum = this._formatNumber(cellValue, colType, col);
      const inputMode = colType === 'integer' ? 'numeric' : 'decimal';
      const numTypeAttr = ` data-numtype="${escapeHtml(colType)}"`;
      const placesAttr = colType === 'currency' ? ` data-decimal-places="${this._decimalPlaces(col)}"` : '';
      if (colReadonly) {
        return `<span class="nsd-table-static nsd-number-field" data-col-key="${escapeHtml(col.key)}" data-val="${escapeHtml(valStr)}">${displayNum !== '' && displayNum != null ? escapeHtml(displayNum) : '&nbsp;'}</span>`;
      }
      return `<input type="text" inputmode="${inputMode}" class="nsd-editor-field nsd-number-field" data-col-key="${escapeHtml(col.key)}"${numTypeAttr}${placesAttr} value="${escapeHtml(displayNum)}" style="width:100%;padding:4px 6px;border:1px solid var(--border);border-radius:4px;font-size:12px;box-sizing:border-box;">`;
    }

    if (colType === 'checkbox') {
      const checked =
        cellValue === true || cellValue === 1 || cellValue === '1' || cellValue === 'true' || cellValue === 'T';
      if (colReadonly) {
        return `<span class="nsd-table-static" style="text-align:center;" data-col-key="${escapeHtml(col.key)}" data-val="${escapeHtml(String(cellValue == null ? '' : cellValue))}">${checked ? 'Yes' : 'No'}</span>`;
      }
      return `<input type="checkbox" class="nsd-table-checkbox" data-col-key="${escapeHtml(col.key)}"${checked ? ' checked' : ''}>`;
    }

    // date / datetime
    if (colType === 'date' || colType === 'datetime') {
      const isDateTime = colType !== 'date';
      const rawVal = cellValue != null && cellValue !== '' ? cellValue : null;
      // A live inline datetime cell renders the stored instant in local time (a
      // rebuild never shifts it); the legacy and static paths keep parseZoneDate.
      const parseDate = isInlineCell === true && isDateTime ? parseStoredDate : parseZoneDate;
      const dateVal = rawVal ? parseDate(rawVal) : null;
      const validDate = dateVal && !isNaN(dateVal.getTime()) ? dateVal : null;
      const inpVal = validDate ? (isDateTime ? this._toDatetimeLocal(validDate) : toLocalDateStr(validDate)) : '';
      if (colReadonly) {
        const dispDate = validDate ? this.formatDate(validDate, col.format, { showTime: isDateTime }) : '';
        return `<span class="nsd-table-static" data-col-key="${escapeHtml(col.key)}" data-val="${escapeHtml(String(cellValue == null ? '' : cellValue))}">${dispDate !== '' && dispDate != null ? escapeHtml(dispDate) : '&nbsp;'}</span>`;
      }
      return `<div class="nsd-date-wrapper"><input type="${isDateTime ? 'datetime-local' : 'date'}" class="nsd-editor-field" data-col-key="${escapeHtml(col.key)}" value="${escapeHtml(inpVal)}" style="padding:4px 6px;border:1px solid var(--border);border-radius:4px;font-size:12px;box-sizing:border-box;">${this._dateIconSvg()}</div>`;
    }

    // time
    if (colType === 'time') {
      const displayTime = this._formatTime(cellValue, col);
      if (colReadonly) {
        return `<span class="nsd-table-static" data-col-key="${escapeHtml(col.key)}" data-val="${escapeHtml(valStr)}">${displayTime !== '' && displayTime != null ? escapeHtml(displayTime) : '&nbsp;'}</span>`;
      }
      return `<input type="text" class="nsd-editor-field nsd-time-field" data-col-key="${escapeHtml(col.key)}" value="${escapeHtml(displayTime)}" style="width:100%;padding:4px 6px;border:1px solid var(--border);border-radius:4px;font-size:12px;box-sizing:border-box;">`;
    }

    // textarea (multi-line)
    if (colType === 'textarea') {
      if (colReadonly) {
        return `<span class="nsd-table-static" data-col-key="${escapeHtml(col.key)}" data-val="${escapeHtml(valStr)}">${valStr !== '' && valStr != null ? escapeHtml(valStr) : '&nbsp;'}</span>`;
      }
      return `<textarea class="nsd-editor-field" data-col-key="${escapeHtml(col.key)}" style="width:100%;min-height:44px;padding:4px 6px;border:1px solid var(--border);border-radius:4px;font-size:12px;box-sizing:border-box;resize:vertical;">${escapeHtml(valStr)}</textarea>`;
    }

    // text (default)
    if (colReadonly) {
      return `<span class="nsd-table-static" data-col-key="${escapeHtml(col.key)}" data-val="${escapeHtml(valStr)}">${valStr !== '' && valStr != null ? escapeHtml(valStr) : '&nbsp;'}</span>`;
    }
    return `<input type="text" class="nsd-editor-field" data-col-key="${escapeHtml(col.key)}" value="${escapeHtml(valStr)}" style="width:100%;padding:4px 6px;border:1px solid var(--border);border-radius:4px;font-size:12px;box-sizing:border-box;">`;
  };

  /**
   * Resolve a table column's data key: explicit `key` when set, else `name`
   * (allows spec-style columns declared with `name` only).
   */
  EntryDialog.prototype._colKey = function (col) {
    return col && col.key != null && col.key !== '' ? col.key : col ? col.name : null;
  };

  /**
   * Resolve a table field's literal modes. Every rule reads LITERAL descriptor
   * values only (never resolvers and never a `view` layout), so a table's mode
   * is constant for the dialog's lifetime and the rendered controls, the
   * handlers and Save always agree.
   *   inlineTable: the table declares literal `readonly: true` and this is not a
   *                `view` dialog.
   *   selectable:  literal `selectable: true` on an inline table.
   *   search:      literal `search: true`, on any table.
   */
  EntryDialog.prototype._tableModes = function (field) {
    const isView = !!(this._activeFormLayout && this._activeFormLayout.view === true);
    const inlineTable = !!field && field.readonly === true && !isView;
    return {
      inlineTable: inlineTable,
      selectable: inlineTable && field.selectable === true,
      search: !!field && field.search === true,
    };
  };

  /** An inline column: literal `readonly: false` on an inline table. */
  EntryDialog.prototype._isInlineColumn = function (mode, col) {
    return !!mode && mode.inlineTable === true && !!col && col.readonly === false;
  };

  /** True when a table has at least one inline column (its Save gate differs). */
  EntryDialog.prototype._hasInlineColumn = function (mode, columns) {
    if (!mode || !mode.inlineTable) return false;
    return (Array.isArray(columns) ? columns : []).some((col) => this._isInlineColumn(mode, col));
  };

  /** A row holds a value when any key other than the selection flag does. */
  EntryDialog.prototype._tableRowHasValue = function (entry, ignoreSelected) {
    if (!entry) return false;
    return Object.keys(entry).some(function (k) {
      if (ignoreSelected && k === 'selected') return false;
      return entry[k] !== undefined && entry[k] !== '';
    });
  };

  /**
   * The rows a table publishes and compares with: the selection flag stripped
   * and value-less rows dropped. The live baseline, the dispatch and Save all
   * use this one representation, so a selection toggle can never look like a
   * value change and a seeded blank row cannot make the first reload look
   * changed.
   */
  EntryDialog.prototype._neutralTableRows = function (rows) {
    const neutral = [];
    (Array.isArray(rows) ? rows : []).forEach((entry) => {
      const row = Object.assign({}, entry || {});
      delete row.selected;
      if (this._tableRowHasValue(row, true)) neutral.push(row);
    });
    return neutral;
  };

  /** The `.nsd-table-field` element of a rendered table (empty when absent). */
  EntryDialog.prototype._findTableField = function (tableName) {
    if (!this._$editor || !this._$editor.length || tableName == null) return this.$();
    const name = String(tableName);
    return this._$editor
      .find('.nsd-table-field')
      .filter(function () {
        return this.getAttribute('data-field-name') === name;
      })
      .first();
  };

  /** Every row's committed value of a rendered table, in DOM order. */
  EntryDialog.prototype._readTableRows = function ($field) {
    const self = this;
    const rows = [];
    if (!$field || !$field.length) return rows;
    const $rows = $field.find('.nsd-table-rows');
    if (!$rows.length) return rows;
    // Only the container's children are rows (the empty-state placeholder shares
    // the container), so no deeper selector pass is needed.
    $rows.children('.nsd-table-row').each(function () {
      rows.push(self._readTableRowValue(self.$(this)));
    });
    return rows;
  };

  /** Write a row's selection flag into its committed value. */
  EntryDialog.prototype._setRowSelected = function ($row, isSelected) {
    const entry = this._readTableRowValue($row);
    if (isSelected) entry.selected = true;
    else delete entry.selected;
    $row.find('.nsd-table-row-value').val(JSON.stringify(entry));
  };

  /**
   * Sync the header select-all checkbox with the rows the filter leaves visible
   * (checked when all of them are checked, indeterminate when only some are).
   * Hidden rows keep their own flags. Driven by the `nsd-row-filtered` marker,
   * never by `:visible` (the editor is hidden during the initial render).
   */
  EntryDialog.prototype._syncTableSelectAll = function ($field) {
    if (!$field || !$field.length) return;
    const $all = $field.find('.nsd-table-select-all').first();
    if (!$all.length) return;
    const $rows = $field.find('.nsd-table-rows .nsd-table-row').not('.nsd-row-filtered');
    // Count the rendered row checkboxes (each row has exactly one) instead of
    // parsing every row's committed JSON.
    const checked = $rows.find('.nsd-table-row-select:checked').length;
    $all.prop('checked', $rows.length > 0 && checked === $rows.length);
    $all.prop('indeterminate', checked > 0 && checked < $rows.length);
  };

  /**
   * Set one row's selection flag on a selection-effective table - the
   * programmatic counterpart of that row's own checkbox, so a column onChange
   * can decide whether the row it just edited becomes selected. Writes the same
   * committed value and box state the checkbox writes and syncs the header, so
   * Save, the select-all box and the filter keep one representation. Selection
   * stays Save-only: it never dispatches the table's onChange, never re-renders
   * a row and never calls setValue. Chainable, and a no-op for an unknown or
   * non-selectable table, a table whose markup is not mounted, an index out of
   * range and any other argument type.
   */
  EntryDialog.prototype.setRowSelected = function (table, rowIndex, isSelected) {
    // Only a string or a number names a table. Nothing else is stringified, so a
    // caller-supplied object with a throwing toString cannot raise here.
    if (typeof table !== 'string' && typeof table !== 'number') return this;
    const field = this._getLayoutField(String(table));
    if (!field || field.type !== 'table' || !this._tableModes(field).selectable) return this;
    const $field = this._findTableField(table);
    if (!$field.length) return this;
    if (!Number.isInteger(rowIndex) || rowIndex < 0) return this;
    // The indexed child of the rows container, as the row index is defined
    // everywhere else (a blank row and the empty-state placeholder included).
    const $rows = $field.find('.nsd-table-rows');
    const el = $rows.length ? $rows[0].children[rowIndex] : null;
    if (!el) return this;
    const $row = this.$(el);
    if (!$row.hasClass('nsd-table-row')) return this;
    const flag = !!isSelected;
    this._setRowSelected($row, flag);
    $row.find('.nsd-table-row-select').prop('checked', flag);
    const key = String(table);
    const guarded = this._isTableGuarded(key);
    // While this table's inline commit runs, its staged rows are what a later
    // ctx.setTableValue in the same callback rebuilds from, so they carry the
    // flag too. Replaced with a copy, so nothing the caller passed is modified.
    const staged = this._tableStagedRows[key];
    if (guarded && Array.isArray(staged) && rowIndex < staged.length) {
      const copy = staged.slice();
      const entry = Object.assign({}, copy[rowIndex] || {});
      if (flag) entry.selected = true;
      else delete entry.selected;
      copy[rowIndex] = entry;
      this._tableStagedRows[key] = copy;
    }
    this._syncTableSelectAll($field);
    // Outside a commit the write dirties the dialog like the checkbox does; a
    // commit defers that to its single publication, which is the only place that
    // can still be rejected.
    if (guarded) this._tablePendingSelection[key] = true;
    else this._editorDirty = true;
    return this;
  };

  /**
   * A table row's displayed text for the search filter: static cells by their
   * text, single-select cells by their label, live controls by their current
   * value, checkbox cells as yes/no. The selection column is excluded.
   */
  EntryDialog.prototype._tableRowSearchText = function ($row) {
    const self = this;
    const parts = [];
    $row.find('.nsd-table-row-cells .nsd-table-cell').each(function () {
      const $cell = self.$(this);
      if ($cell.hasClass('nsd-table-select-cell')) return;
      // A single-select cell matches its displayed label only - never its hidden
      // value, its options or its dropdown's option-search text.
      const $select = $cell.find('.nsd-tag-input-wrapper.nsd-single-select');
      if ($select.length) {
        parts.push($select.find('.nsd-select-label').text());
        return;
      }
      const $static = $cell.find('.nsd-table-static');
      if ($static.length) {
        parts.push($static.text());
        return;
      }
      const $checkbox = $cell.find('input[type="checkbox"]').first();
      if ($checkbox.length) {
        parts.push($checkbox.prop('checked') ? 'yes' : 'no');
        return;
      }
      // A live cell matches its current value.
      $cell.find('input, textarea, select').each(function () {
        parts.push(String(self.$(this).val() == null ? '' : self.$(this).val()));
      });
    });
    return parts.join(' ').toLowerCase();
  };

  /**
   * A rendered table field's search input. The input is a sibling placed just before the
   * bordered container (both live in the field's label wrapper), so it is never found
   * inside `.nsd-table-field` - this is the one place that knows the relationship.
   */
  EntryDialog.prototype._tableSearchInput = function ($field) {
    if (!$field || !$field.length) return this.$();
    return $field.prev('.nsd-table-search');
  };

  /**
   * Apply the table's search query to its rows. A non-matching row is marked
   * `nsd-row-filtered` and hidden - never removed, so Save, dispatch and the row
   * indices keep working - except the row currently being edited. Matching is
   * computed for every row, so the "No matches" line is about matches rather
   * than visibility. Also refreshes the header select-all state, so it runs
   * after every rows rebuild and every row addition or removal.
   */
  EntryDialog.prototype._applyTableFilter = function ($field) {
    if (!$field || !$field.length) return;
    const mode = this._tableModes(this._getLayoutField($field.attr('data-field-name')));
    const $query = this._tableSearchInput($field);
    if (mode.search && $query.length) {
      const self = this;
      const query = String($query.val() == null ? '' : $query.val())
        .trim()
        .toLowerCase();
      let matches = 0;
      let total = 0;
      $field.find('.nsd-table-rows .nsd-table-row').each(function () {
        const $row = self.$(this);
        total += 1;
        const isMatch = query === '' || self._tableRowSearchText($row).indexOf(query) !== -1;
        if (isMatch) matches += 1;
        // The row being edited stays visible, so it is never marked filtered.
        const isFiltered = !isMatch && !$row.hasClass('active');
        $row.toggleClass('nsd-row-filtered', isFiltered);
        $row.css('display', isFiltered ? 'none' : '');
      });
      // An empty table already shows "No records available.", so only add the
      // "No matches" line when there are rows and none of them match.
      $field.find('.nsd-table-no-matches').toggle(query !== '' && total > 0 && matches === 0);
    }
    this._syncTableSelectAll($field);
  };

  /** Resolve the layout field descriptor for the row's table field. */
  EntryDialog.prototype._getTableConfig = function ($row) {
    const $field = $row.closest('.nsd-table-field');
    // Read the raw attribute (never jQuery's coerced .data()) for the lookup.
    const field = this._getLayoutField($field.attr('data-field-name'));
    return { field: field, columns: (field && field.columns) || [] };
  };

  /** Parse a row's committed value from its hidden input. */
  EntryDialog.prototype._readTableRowValue = function ($row) {
    let entry = {};
    try {
      entry = JSON.parse($row.find('.nsd-table-row-value').val() || '{}');
    } catch (e) {
      entry = {};
    }
    return entry;
  };

  /**
   * Convert one cell's raw value to the value a row read (and a callback) sees:
   * numbers, dates and times are parsed, and empty means undefined for those
   * types; every other type is taken as it is.
   */
  EntryDialog.prototype._parseCellValue = function (col, raw) {
    const isEmpty = raw === '' || raw == null;
    if (this._isNumericType(col.type)) return isEmpty ? undefined : this._parseNumber(raw, col.type, col);
    if (col.type === 'date' || col.type === 'datetime') return isEmpty ? undefined : parseZoneDate(raw);
    if (col.type === 'time') return isEmpty ? undefined : this._parseTime(raw, col);
    return raw;
  };

  /** Read the active row's input values into a row object (''/undefined = empty). */
  EntryDialog.prototype._readTableRowInputs = function ($row, columns) {
    const rowObj = {};
    let anyValue = false;
    for (const col of columns) {
      const dk = this._colKey(col);
      const $cell = $row.find(`[data-col-key="${dk}"]`).first();
      let cellVal;
      if (col.type === 'checkbox') {
        cellVal = $cell.is('input[type="checkbox"]')
          ? $cell.prop('checked') === true
          : String($cell.data('val')) === 'true';
      } else if ($cell.hasClass('nsd-tag-input-wrapper')) {
        cellVal = $cell.find('.nsd-select-value').val();
      } else if ($cell.is('input, select, textarea')) {
        cellVal = $cell.val();
      } else {
        cellVal = $cell.data('val');
      }
      cellVal = this._parseCellValue(col, cellVal);
      rowObj[dk] = cellVal;
      if (cellVal !== undefined && cellVal !== '') anyValue = true;
    }
    return { row: rowObj, anyValue: anyValue };
  };

  /** Re-render a row in the given mode (read-only unless active === true). */
  EntryDialog.prototype._rerenderTableRow = function ($row, active) {
    const cfg = this._getTableConfig($row);
    const entry = this._readTableRowValue($row);
    const $field = $row.closest('.nsd-table-field');
    $row.replaceWith(this._buildTableRowHtml(cfg.columns, entry, cfg.field, active));
    this._applyTableFilter($field);
  };

  /**
   * Validate and commit an active row's inputs (shared by OK and the row-switch
   * auto-commit). Returns 'invalid' (alert shown, row stays active), 'empty'
   * (no values - nothing committed), or 'committed'.
   */
  EntryDialog.prototype._commitTableRow = function ($row, opts) {
    const cfg = this._getTableConfig($row);
    const read = this._readTableRowInputs($row, cfg.columns);
    const prevEntry = this._readTableRowValue($row);
    const $field = $row.closest('.nsd-table-field');
    const tableName = $field.length ? $field.data('field-name') : cfg.field ? cfg.field.name : null;
    const rowIndex = $field.length ? $field.find('.nsd-table-rows .nsd-table-row').index($row) : -1;
    // Per-column required/validate (visible columns only) - uses ctx with row scope
    for (const col of cfg.columns) {
      const dk = this._colKey(col);
      const colCtx = this._buildCtx({ table: tableName, column: col.name, rowIndex: rowIndex, value: read.row[dk] });
      const colVisible = col.visible == null ? true : this._resolveProp(col.visible, colCtx);
      if (!colVisible) continue;
      const isRequired = this._resolveProp(col.required, colCtx) === true;
      if (isRequired) {
        const v = read.row[dk];
        if (v === undefined || v === '') {
          $row.addClass('nsd-field-invalid');
          const fieldLabel = (cfg.field && (cfg.field.label || cfg.field.name)) || 'Field';
          alert(`${fieldLabel}: ${col.label || dk} is required`);
          return 'invalid';
        }
      }
      if (typeof col.validate === 'function') {
        const v = read.row[dk];
        let ok = true;
        try {
          ok = col.validate(v, colCtx);
        } catch (e) {
          safeLog('error', `${MODULE_NAME}:validate`, (e && e.message) || e);
          ok = true;
        }
        if (!ok) {
          $row.addClass('nsd-field-invalid');
          // revert this cell to previous value
          const prevVal = prevEntry ? prevEntry[dk] : undefined;
          // find cell and revert via DOM helper
          const $cell = $row.find(`[data-col-key="${dk}"]`).first();
          if ($cell.length) {
            if ($cell.is('input, select')) $cell.val(prevVal != null ? String(prevVal) : '');
            else if ($cell.hasClass('nsd-tag-input-wrapper')) {
              $cell.find('.nsd-select-value').val(prevVal != null ? String(prevVal) : '');
            }
          }
          return 'invalid';
        }
      }
    }
    if (!read.anyValue) return 'empty';
    // Whole-row gate: field.validateRow runs on non-blank committed rows, after
    // per-column required/validate. false silently blocks (row stays active +
    // flagged) - no alert - consistent with the per-column validate path.
    if (!this._runValidateRow(cfg.field, tableName, rowIndex, read.row)) {
      $row.addClass('nsd-field-invalid');
      return 'invalid';
    }
    this._writeTableRowCommit($row, cfg, read.row, prevEntry, $field, rowIndex, {
      noDispatch: !!(opts && opts.noDispatch),
    });
    return 'committed';
  };

  /**
   * Run a table field's whole-row gate. Returns false when `validateRow` rejects
   * the row (silently - the caller decides whether to flag, revert or re-render)
   * and true when there is no gate or it passes. A throwing hook is logged and
   * treated as a pass, like the per-column validate.
   */
  EntryDialog.prototype._runValidateRow = function (field, tableName, rowIndex, row) {
    if (!field || typeof field.validateRow !== 'function') return true;
    const rowCtx = this._buildCtx({ table: tableName, rowIndex: rowIndex, value: row });
    let rowOk = true;
    try {
      rowOk = field.validateRow(row, rowCtx) !== false;
    } catch (e) {
      safeLog('error', `${MODULE_NAME}:validateRow`, (e && e.message) || e);
      rowOk = true;
    }
    return rowOk;
  };

  /**
   * Write a validated row and run its commit side effects: the hidden row JSON,
   * the re-render (unless suppressed), the changed columns' onChange hooks and
   * the table-field dispatch (unless suppressed). Shared by the OK path and the
   * inline auto-commit, which suppresses the re-render (it must not lose focus
   * or an open dropdown) and the dispatch (it publishes once itself) and marks
   * the dialog dirty only when that publication is accepted.
   */
  EntryDialog.prototype._writeTableRowCommit = function ($row, cfg, row, prevEntry, $field, rowIndex, opts) {
    // The inline path passes its descriptor/raw table name so its callbacks see a
    // string in ctx.table; the OK path keeps jQuery's reading, as before.
    const tableName =
      opts && opts.tableName !== undefined
        ? opts.tableName
        : $field && $field.length
          ? $field.data('field-name')
          : cfg.field
            ? cfg.field.name
            : null;
    $row.find('.nsd-table-row-value').val(JSON.stringify(row));
    if (!(opts && opts.rerender === false)) this._rerenderTableRow($row, false);
    // A click-to-edit commit publishes once, after its column callbacks return:
    // the guard stages the rows just written, so inside the callbacks
    // getTableValue/setTableValue address the committed row - a new row at its own
    // index included - and no nested rebuild re-publishes. An inline commit
    // already holds its own guard.
    const mode = cfg.field ? this._tableModes(cfg.field) : null;
    const isClickToEdit =
      !!mode && !mode.inlineTable && !(this._activeFormLayout && this._activeFormLayout.view === true);
    const holdsGuard = isClickToEdit && !this._isTableGuarded(tableName);
    if (holdsGuard) this._holdTableGuard(tableName);
    // While a guard is held, the column callbacks read and write the staged rows,
    // so each successive write sees the previous one.
    if ($field && $field.length && this._isTableGuarded(tableName)) {
      this._tableStagedRows[String(tableName)] = this._readTableRows($field);
    }
    // The OK path marks the dialog dirty here; an inline commit marks it only
    // when its single publication is accepted.
    if (!(opts && opts.markDirty === false)) this._editorDirty = true;
    const liveDraft = tableName == null ? null : this._liveColumnDraft[String(tableName)];
    try {
      // Per-column onChange for changed cells
      for (const col of cfg.columns) {
        if (typeof col.onChange !== 'function') continue;
        const dk = this._colKey(col);
        const prevVal = prevEntry ? prevEntry[dk] : undefined;
        // An earlier callback may have rewritten this row: with the guard held its
        // writes are staged, so the current value wins over the one read before the
        // loop (and is what this callback receives as ctx.value). An equal value
        // keeps the read one, so a date stays a Date rather than its serialized form;
        // a differing one is parsed like a cell read, so its callback type still
        // matches the column.
        let newVal = row[dk];
        if (holdsGuard) {
          const stagedRow = this._tableRowAt(tableName, rowIndex);
          if (stagedRow && !this._tableCellValuesEqual(col, newVal, stagedRow[dk])) {
            newVal = this._parseCellValue(col, stagedRow[dk]);
          }
        }
        if (String(prevVal) === String(newVal)) continue;
        // A value this column's callback already ran with, live in this very row,
        // is not fired again. A value that reached the row another way (a rowInit
        // seed, another column's write) has no entry and still fires once here.
        if (
          liveDraft &&
          liveDraft.rowIndex === rowIndex &&
          dk in liveDraft.fired &&
          this._tableCellValuesEqual(col, liveDraft.fired[dk], newVal)
        )
          continue;
        const colCtx = this._buildCtx({ table: tableName, column: col.name, rowIndex: rowIndex, value: newVal });
        // extend ctx to have row-scoped helpers already via _buildCtx
        try {
          col.onChange(colCtx);
        } catch (e) {
          safeLog('error', `${MODULE_NAME}:onChange`, (e && e.message) || e);
        }
      }
    } finally {
      if (holdsGuard) {
        this._releaseTableGuard(tableName);
        this._tableStagedRows[String(tableName)] = null;
      }
      // The draft is committed (or dropped): its row is no longer uncommitted.
      this._clearLiveColumnDraft(tableName);
    }
    // Generic table-field change dispatch (committed row value); the reload path
    // and the inline auto-commit dispatch once themselves afterwards.
    if ($field && $field.length && !(opts && opts.noDispatch)) {
      this._dispatchTableFieldChange($field.data('field-name'));
    }
  };

  /**
   * Run a table column's validate fn live, the moment a cell is edited (blur /
   * enter / change). On failure the cell is silently reverted to its committed
   * value and the row flagged .nsd-field-invalid. Empty values are skipped
   * here - empty is a commit-time / required concern. Single-select cells
   * (no native change) still validate at commit. Returns true when the edit may
   * be committed (no validator, an empty value, or a passing one); the inline
   * auto-commit uses that result to decide whether to write the row.
   */
  EntryDialog.prototype._validateTableCellLive = function ($el, known) {
    if (!$el || !$el.length) return true;
    const $row = $el.closest('.nsd-table-row');
    if (!$row.length) return true;
    const cfg = this._getTableConfig($row);
    if (!cfg || !cfg.field) return true;
    const $cell = $el.is('.nsd-table-cell') ? $el : $el.closest('.nsd-table-cell');
    const dk = $el.attr('data-col-key') || ($cell.length ? $cell.attr('data-col-key') : null);
    if (dk == null) return true;
    const col =
      known && known.col
        ? known.col
        : (cfg.columns || []).filter(
            function (c) {
              return this._colKey(c) === dk;
            }.bind(this)
          )[0];
    if (!col) return true;
    if (typeof col.validate !== 'function') return true;
    const $field = $cell.closest('.nsd-table-field');
    // An inline commit passes the descriptor/raw table name and the row index it
    // already resolved; a direct call keeps jQuery's reading, as before.
    const tableName = known && known.tableName !== undefined ? known.tableName : $field.length ? $field.data('field-name') : null;
    const rowIndex =
      known && known.rowIndex != null
        ? known.rowIndex
        : $field.length
          ? $field.find('.nsd-table-rows .nsd-table-row').index($row)
          : -1;
    // The inline commit already read the edited cell, so only a direct call reads
    // every column here.
    const val = known && 'value' in known ? known.value : this._readTableRowInputs($row, cfg.columns).row[dk];
    // Empty (or not-yet-entered) non-required values are allowed at edit time;
    // required gates them at commit. Also avoids Number('')-style NaN traps.
    if (val === undefined || val === '') return true;
    const colCtx = this._buildCtx({ table: tableName, column: col.name, rowIndex: rowIndex, value: val });
    // Legacy path: a column the proposed value hides is not validated (unchanged).
    // An inline cell was rendered as a live control and the user edited it, so its
    // validator always runs - re-resolving `visible` with the proposed value would
    // let that value hide the column and skip its validate.
    if (!known) {
      const colVisible = col.visible == null ? true : this._resolveProp(col.visible, colCtx);
      if (!colVisible) return true;
    }
    let ok = true;
    try {
      ok = col.validate(val, colCtx);
    } catch (e) {
      safeLog('error', `${MODULE_NAME}:validate`, (e && e.message) || e);
      ok = true;
    }
    if (ok) return true;
    // Revert this cell and flag the row. An active row of a click-to-edit table
    // goes back to the value it last accepted (a user edit or a live callback
    // write), so the recalculated cells and the reverted one still agree; every
    // other cell - an inline cell included - reverts to its committed row value.
    const liveDraft = this._liveDraftRecord(tableName, rowIndex);
    let revertVal;
    if (liveDraft && dk in liveDraft.draft) {
      revertVal = liveDraft.draft[dk];
    } else {
      const prevEntry = this._readTableRowValue($row);
      revertVal = prevEntry ? prevEntry[dk] : undefined;
    }
    this._revertTableCell($row, $el, col, revertVal);
    return false;
  };

  /**
   * Silently revert one table cell to its previously committed value and flag
   * the row. The single-select wrapper is resolved INSIDE the cell, so a
   * rejected pick restores the previous label as well as the hidden value.
   */
  EntryDialog.prototype._revertTableCell = function ($row, $el, col, prevVal) {
    const $cell = $el.is('.nsd-table-cell') ? $el : $el.closest('.nsd-table-cell');
    const isInlineCell = this._isInlineCellControl($el);
    const $wrapper = $cell.find('.nsd-tag-input-wrapper').first();
    if ($wrapper.length) {
      const prevStr = prevVal != null ? String(prevVal) : '';
      if (isInlineCell) {
        // A live inline cell shows its committed value again, label included.
        this._syncSelectValue($wrapper, prevStr);
      } else {
        // An ordinary active-row cell keeps the legacy display path: only the
        // hidden value is restored; the option handler paints the label it always
        // painted.
        $wrapper.find('.nsd-select-value').val(prevStr);
      }
      // A live inline cell's baseline follows the restored value.
      if (isInlineCell) this._recordCellBaseline($el);
      $row.addClass('nsd-field-invalid');
      return;
    }
    const $ctrl = $el.is('input, select, textarea') ? $el : $cell.find('input, select, textarea').first();
    if ($ctrl.length) {
      if ($ctrl.attr('type') === 'checkbox') {
        // A live inline cell restores the state its render shows (which also reads
        // a seeded 'T' as checked); a default active row keeps exactly the
        // coercion it had before, so its rejected-uncheck behavior is unchanged.
        const checked =
          prevVal === true ||
          prevVal === 1 ||
          prevVal === '1' ||
          prevVal === 'true' ||
          (prevVal === 'T' && isInlineCell);
        $ctrl.prop('checked', checked);
      } else if (this._isNumericType(col.type)) {
        $ctrl.val(prevVal != null && prevVal !== '' ? this._formatNumber(prevVal, col.type, col) : '');
      } else if (col.type === 'date' || col.type === 'datetime') {
        const isDateTime = col.type !== 'date';
        // A live inline datetime cell shows the stored instant in local time, the
        // same way it renders; the legacy path keeps parseZoneDate.
        const parseDate = isInlineCell && isDateTime ? parseStoredDate : parseZoneDate;
        const p = prevVal != null && prevVal !== '' ? parseDate(prevVal) : null;
        const pd = p && !isNaN(p.getTime()) ? p : null;
        $ctrl.val(pd ? (isDateTime ? this._toDatetimeLocal(pd) : toLocalDateStr(pd)) : '');
      } else if (col.type === 'time') {
        $ctrl.val(prevVal != null && prevVal !== '' ? this._formatTime(prevVal, col) : '');
      } else {
        $ctrl.val(prevVal != null ? String(prevVal) : '');
      }
    }
    // A live inline cell's baseline follows the restored value, so Enter after a
    // rejected edit sees the control as unedited again.
    if (isInlineCell) this._recordCellBaseline($el);
    $row.addClass('nsd-field-invalid');
  };

  /**
   * True when a control is a live cell: the control of an inline column inside
   * an inline table. Rendering and auto-commit share this one predicate.
   */
  EntryDialog.prototype._isInlineCellControl = function ($el) {
    const $row = $el.closest('.nsd-table-row');
    if (!$row.length) return false;
    const cfg = this._getTableConfig($row);
    if (!cfg || !cfg.field) return false;
    const mode = this._tableModes(cfg.field);
    if (!mode.inlineTable) return false;
    const dk = $el.attr('data-col-key');
    if (dk == null) return false;
    const col = (cfg.columns || []).find((c) => this._colKey(c) === dk);
    return this._isInlineColumn(mode, col);
  };

  /**
   * True when a freshly read cell value differs from the row's committed one. Date
   * columns are compared as instants in their committed representation, so a
   * serialized instant and the Date the control reads back for the same moment are
   * equal in every timezone; an empty value matches a missing one, so an untouched
   * cell is never a change.
   */
  EntryDialog.prototype._tableCellValuesEqual = function (col, committed, read) {
    const isDateCol = !!col && (col.type === 'date' || col.type === 'datetime');
    if (isDateCol) {
      const key = function (value) {
        if (value == null || value === '') return '';
        const date = parseStoredDate(value);
        return date && !isNaN(date.getTime()) ? date.toISOString() : '';
      };
      return key(committed) === key(read);
    }
    const isEmpty = function (value) {
      return value == null || value === '';
    };
    if (isEmpty(committed) && isEmpty(read)) return true;
    return String(committed) === String(read);
  };

  /**
   * True when a live cell's control no longer shows what it was rendered with. The
   * comparison uses the control's own DOM baseline (the `value` attribute it was
   * rendered with, or `checked` for a checkbox), never the stored data: a control
   * displays a formatted form (a datetime drops seconds, a number is grouped), so
   * only that baseline tells whether the user edited it. A column `defaultValue`
   * resolver is therefore never re-evaluated here. The inline commit uses it to
   * skip an unedited cell, and the live column sequence uses it to tell an edit
   * from a control that still shows its seed.
   */
  EntryDialog.prototype._isInlineCellEdited = function ($el) {
    if (!$el || !$el.length) return false;
    const $ctrl = $el.is('input, textarea, select') ? $el : $el.find('input, textarea, select').first();
    if (!$ctrl.length) return false;
    // The baseline is the control's last ACCEPTED display value (recorded after a
    // commit or a revert); until one is recorded it is the value the control was
    // rendered with. Comparing display values keeps a rendered format (a datetime
    // without seconds, a grouped number) from looking like an edit.
    const baseline = $ctrl.data('nsdCellBaseline');
    if (($ctrl.attr('type') || '') === 'checkbox') {
      const accepted = baseline === undefined ? $ctrl.prop('defaultChecked') : baseline === true || baseline === 'true';
      return $ctrl.prop('checked') !== accepted;
    }
    const accepted = baseline === undefined ? $ctrl.prop('defaultValue') : baseline;
    const current = $ctrl.val();
    return String(current == null ? '' : current) !== String(accepted == null ? '' : accepted);
  };

  /**
   * Record a control's current display value as its accepted baseline, after an
   * accepted inline commit or a successful revert, so the Enter fallback compares
   * against the last committed value instead of the initial render.
   */
  EntryDialog.prototype._recordCellBaseline = function ($el) {
    if (!$el || !$el.length) return;
    const $ctrl = $el.is('input, textarea, select') ? $el : $el.find('input, textarea, select').first();
    if (!$ctrl.length) return;
    if (($ctrl.attr('type') || '') === 'checkbox') $ctrl.data('nsdCellBaseline', $ctrl.prop('checked') === true);
    else $ctrl.data('nsdCellBaseline', String($ctrl.val() == null ? '' : $ctrl.val()));
  };

  /**
   * The uncommitted draft record of a click-to-edit table's active row, when it
   * belongs to that row: `{ rowIndex, draft, fired }`.
   *   draft: a column key's current draft value, always in the form the cell reads
   *          back - an accepted user edit, or what a live callback wrote. It is
   *          the baseline the no-change check and a rejected edit's revert use.
   *   fired: a column key's value whose onChange was invoked live, so the commit
   *          does not invoke it again for that value.
   * The record lives on the dialog, not on the row element: a commit replaces the
   * row before its callback loop runs.
   */
  EntryDialog.prototype._liveDraftRecord = function (tableName, rowIndex) {
    if (tableName == null) return null;
    const record = this._liveColumnDraft[String(tableName)];
    return record && record.rowIndex === rowIndex ? record : null;
  };

  /** The draft record of a table row, created when that row has none yet. */
  EntryDialog.prototype._openLiveDraft = function (tableName, rowIndex) {
    let record = this._liveDraftRecord(tableName, rowIndex);
    if (!record) {
      record = { rowIndex: rowIndex, draft: Object.create(null), fired: Object.create(null) };
      this._liveColumnDraft[String(tableName)] = record;
    }
    return record;
  };

  /** Drop a table's draft record: its row is no longer being edited. */
  EntryDialog.prototype._clearLiveColumnDraft = function (tableName) {
    if (tableName == null) return;
    delete this._liveColumnDraft[String(tableName)];
  };

  /**
   * Run a column's onChange live, for a cell edit (change / Enter) in the active
   * row of a click-to-edit table. Order: no-change check against the row's draft
   * value -> column `validate` (a rejected edit reverts the cell and returns) ->
   * record the accepted value -> that column's onChange. Nothing is published: no
   * table-field onChange, no setValue, no row write, no re-render. The row stays
   * active and uncommitted until OK, a row switch, `+ Add row` or Save, and the
   * edit itself already marks the dialog dirty through the generic handler.
   */
  EntryDialog.prototype._liveColumnCellChange = function ($el) {
    if (!$el || !$el.length) return;
    const $row = $el.closest('.nsd-table-row');
    // The active row of a click-to-edit table is the whole scope: the routing
    // handlers send an inline cell to its own per-cell commit first, and every
    // other row is a read-only render.
    if (!$row.length || !$row.hasClass('active')) return;
    const cfg = this._getTableConfig($row);
    if (!cfg || !cfg.field) return;
    const dk = $el.attr('data-col-key');
    const col = (cfg.columns || []).find((c) => this._colKey(c) === dk);
    if (!col) return;
    const $field = $row.closest('.nsd-table-field');
    if (!$field.length) return;
    const tableName = $field.data('field-name');
    const rowIndex = $field.find('.nsd-table-rows .nsd-table-row').index($row);
    // The value the cell now holds against the baseline it is compared with. When
    // this row already accepted a value for the column (an edit or a live write)
    // that value is the baseline. Until then the cell must first differ from what
    // it was RENDERED with: a control still showing its render (a rowInit seed, a
    // committed value or a column defaultValue) was not edited, so Enter in it
    // fires nothing and leaves the OK-time callback alone.
    const value = this._readTableRowInputs($row, [col]).row[dk];
    const record = this._liveDraftRecord(tableName, rowIndex);
    let baseline;
    if (record && dk in record.draft) {
      baseline = record.draft[dk];
    } else {
      // A single-select cell only fires `change` from an option pick, which is
      // always an edit (its hidden input keeps no rendered baseline of its own);
      // every other control must differ from what it was RENDERED with first.
      if (!$el.hasClass('nsd-select-value') && !this._isInlineCellEdited($el)) return;
      baseline = this._readTableRowValue($row)[dk];
    }
    if (this._tableCellValuesEqual(col, baseline, value)) return;
    // Column validate next, on the unchanged legacy path: a rejected edit reverts
    // the cell and never reaches the callback, so nothing is recorded for it.
    if (!this._validateTableCellLive($el)) return;
    // The accepted value is recorded for every column (the baseline above and a
    // rejected edit's revert use it); only a column that has an onChange advances
    // its fired value and runs a callback.
    const next = this._openLiveDraft(tableName, rowIndex);
    next.draft[dk] = value;
    if (typeof col.onChange !== 'function') return;
    // Recorded before the callback runs: a throwing callback is logged and still
    // counts as fired, so the commit never invokes it again.
    next.fired[dk] = value;
    const ctx = this._buildCtx({ table: tableName, column: col.name, rowIndex: rowIndex, value: value });
    // Inside this callback only, a call that names the active row reads and writes
    // that row's on-screen cells. Any other table, and any other row index, keeps
    // the published-row behavior; getValue('<table>') still returns those rows.
    const getTableValue = ctx.getTableValue;
    const setTableValue = ctx.setTableValue;
    ctx.getTableValue = (table, key, idx) => {
      if (String(table) !== String(tableName) || idx !== rowIndex) return getTableValue(table, key, idx);
      const liveCol = (cfg.columns || []).find((c) => this._colKey(c) === key);
      if (!liveCol) return null;
      // A column the row does not render (hidden) has no on-screen value.
      const liveDk = this._colKey(liveCol);
      if (!$row.find(`[data-col-key="${liveDk}"]`).length) return null;
      return this._readTableRowInputs($row, [liveCol]).row[liveDk];
    };
    ctx.setTableValue = (table, key, val, idx) => {
      if (String(table) !== String(tableName) || idx !== rowIndex) return setTableValue(table, key, val, idx);
      const liveCol = (cfg.columns || []).find((c) => this._colKey(c) === key);
      if (liveCol) this._writeLiveCell($row, liveCol, val);
      return this;
    };
    try {
      col.onChange(ctx);
    } catch (e) {
      safeLog('error', `${MODULE_NAME}:onChange`, (e && e.message) || e);
    }
  };

  /**
   * Write one cell of the active row in place - a value a live column callback
   * passed to ctx.setTableValue. A readonly (static) cell is rebuilt from the
   * markup a render produces, so its data-val and its displayed text both carry
   * the value; an editable control keeps its element, its focus and its
   * editability and only gets its rendered display value. Nothing is written to
   * the published rows, the row JSON or any other row. The draft record takes
   * what the cell now reads back (a currency write of 1.234 displays 1.23 and is
   * recorded as 1.23), and never `fired` - this column's callback has not run for
   * it.
   */
  EntryDialog.prototype._writeLiveCell = function ($row, col, value) {
    const dk = this._colKey(col);
    const $field = $row.closest('.nsd-table-field');
    const tableName = $field.length ? $field.data('field-name') : null;
    const rowIndex = $field.length ? $field.find('.nsd-table-rows .nsd-table-row').index($row) : -1;
    const $cell = $row.find(`[data-col-key="${dk}"]`).first();
    if (!$cell.length) return;
    // A checkbox value is normalized to a boolean first: the static renderer paints
    // 1 / 'T' / 'true' as checked, but the read-back (and so the commit) only reads
    // 'true', so a raw 1 would display Yes and carry false.
    if (col.type === 'checkbox') {
      value = value === true || value === 1 || value === '1' || value === 'true' || value === 'T';
    }
    if ($cell.hasClass('nsd-table-static')) {
      $cell.replaceWith(this._buildTableCellHtml(col, value, true, rowIndex, tableName));
    } else if ($cell.hasClass('nsd-tag-input-wrapper')) {
      this._syncSelectValue($cell, value);
    } else if ($cell.is('input[type="checkbox"]')) {
      $cell.prop('checked', value === true);
    } else {
      let display = value == null ? '' : String(value);
      if (this._isNumericType(col.type)) {
        display = this._formatNumber(value, col.type, col);
      } else if (col.type === 'time') {
        display = this._formatTime(value, col);
      } else if (col.type === 'date' || col.type === 'datetime') {
        const date = value == null || value === '' ? null : parseZoneDate(value);
        const valid = date && !isNaN(date.getTime()) ? date : null;
        display = valid ? (col.type === 'datetime' ? this._toDatetimeLocal(valid) : toLocalDateStr(valid)) : '';
      }
      $cell.val(display);
    }
    this._openLiveDraft(tableName, rowIndex).draft[dk] = this._readTableRowInputs($row, [col]).row[dk];
  };

  /**
   * Auto-commit one live cell edit on its `change` (blur / Enter / select pick).
   * The edited control is merged over the row's previously committed value, so
   * static, hidden and absent columns are never touched. Order: column
   * `validate` -> `validateRow` -> write the row -> that column's onChange under
   * the publication guard (which folds its own writes and any nested rebuild
   * into this commit) -> release -> publish once. No implicit re-render, and
   * `required` is enforced at Save, not here.
   */
  EntryDialog.prototype._commitTableCellInline = function ($el) {
    const $row = $el.closest('.nsd-table-row');
    if (!$row.length) return;
    const cfg = this._getTableConfig($row);
    if (!cfg || !cfg.field) return;
    const mode = this._tableModes(cfg.field);
    const dk = $el.attr('data-col-key');
    const col = (cfg.columns || []).find((c) => this._colKey(c) === dk);
    if (!this._isInlineColumn(mode, col)) return;
    const $field = $row.closest('.nsd-table-field');
    // Everything the inline path keys by uses the field's own attribute name, which
    // is also the descriptor's name - so a table called 'null' or '123' is never
    // coerced, and its callbacks receive that string as ctx.table.
    const tableName = $field.length ? $field.attr('data-field-name') : null;
    const rowIndex = $field.length ? $field.find('.nsd-table-rows .nsd-table-row').index($row) : -1;
    const prevEntry = this._readTableRowValue($row);
    const read = this._readTableRowInputs($row, [col]);
    const nextEntry = Object.assign({}, prevEntry);
    if (read.row[dk] === undefined) delete nextEntry[dk];
    else nextEntry[dk] = read.row[dk];
    // A re-entered or untouched value is not a commit: no write, no callback, no
    // publication. Compared in the committed representation, so a date column
    // (committed as a serialized instant) matches the Date the control reads back.
    if (this._tableCellValuesEqual(col, prevEntry[dk], nextEntry[dk])) return;
    // Column validate first - a rejected edit reverts the cell and stays clean.
    // The edited column, its value and the row index were just read, so the shared
    // validator does not read every column again.
    if (!this._validateTableCellLive($el, { col: col, value: read.row[dk], rowIndex: rowIndex, tableName: tableName })) {
      return;
    }
    // Then the whole-row gate, on a row that still holds a value (the ordinary
    // `selected` key only counts as metadata on a selection-effective table).
    const hasValue = this._tableRowHasValue(nextEntry, mode.selectable);
    if (hasValue && !this._runValidateRow(cfg.field, tableName, rowIndex, nextEntry)) {
      this._revertTableCell($row, $el, col, prevEntry[dk]);
      return;
    }
    $row.removeClass('nsd-field-invalid');
    // One pre-edit snapshot for the whole publication - values and flags, blank
    // rows included, selectable or not. Neither a guarded setValue nor a callback
    // write replaces it, so a rejected field validate restores the DOM exactly as
    // it was before this edit (same row count, order and flags).
    const snapshotKey = tableName;
    if (snapshotKey != null) this._tableRollbackSnapshots[snapshotKey] = this._readTableRows($field);
    // A new gesture for this edit. While the publication runs, a nested dispatch
    // (a driver whose onChange reloads another table) must not restart it.
    const wasPublishing = this._inlinePublication;
    this._inlinePublication = true;
    this._fieldChangeVisited = new Set();
    this._holdTableGuard(tableName);
    // One cleanup boundary for the whole publication: an exception escaping the
    // row write must not leave the guard's staged rows, the rollback snapshot, the
    // pending selection or the publication marker behind for a later gesture.
    try {
      try {
        this._writeTableRowCommit($row, cfg, nextEntry, prevEntry, $field, rowIndex, {
          rerender: false,
          noDispatch: true,
          markDirty: false,
          tableName: tableName,
        });
      } finally {
        this._releaseTableGuard(tableName);
        this._tableStagedRows[String(tableName)] = null;
      }
      // The single publication of this edit, after the callback returned. A rejected
      // publish consumes the snapshot to roll back.
      if ($field.length) this._dispatchTableFieldChange(tableName);
      // The accepted commit moves the control's baseline to what it now shows (a
      // rebuild inside the callback re-rendered it, and the new control starts from
      // its rendered value).
      this._recordCellBaseline($el);
    } finally {
      this._inlinePublication = wasPublishing;
      if (snapshotKey != null) delete this._tableRollbackSnapshots[snapshotKey];
      // One publication is over: a selection write it did not consume (it was
      // rejected, so the callback's writes were rolled back) leaves nothing
      // behind to dirty a later edit.
      if (snapshotKey != null) delete this._tablePendingSelection[String(snapshotKey)];
    }
  };

  /**
   * Read a table field's committed rows (non-empty entries only, like Save)
   * and dispatch a field change so onChange/summary/dependents stay live.
   */
  EntryDialog.prototype._dispatchTableFieldChange = function (fieldName) {
    if (!fieldName) return;
    const $field = this._findTableField(fieldName);
    if (!$field.length) return;
    // Publish under the field's own attribute name, so a name jQuery would have
    // coerced (a table called 'null' or '123') still resolves its descriptor.
    const name = $field.attr('data-field-name');
    const field = this._getLayoutField(name);
    const mode = field ? this._tableModes(field) : null;
    const isSelectable = !!(mode && mode.selectable);
    const rows = isSelectable
      ? // Selection is Save-only: the dispatched value never carries a flag and
        // never carries a blank row.
        this._neutralTableRows(this._readTableRows($field))
      : this._readTableRows($field).filter((row) => this._tableRowHasValue(row, false));
    // Inside an inline publication this dispatch keeps that gesture's visited set
    // (see _onUserFieldChange), so the edit publishes once and each field runs once.
    this._onUserFieldChange(name, rows);
  };

  // ========== Tag Input Multi-Select ==========

  EntryDialog.prototype._initTagInputs = function ($container) {
    let self = this;
    $container.find('.nsd-tag-input-wrapper').each(function () {
      let $wrapper = self.$(this);
      // Skip single-select and read-only wrappers
      if ($wrapper.hasClass('nsd-single-select')) return;
      if ($wrapper.hasClass('nsd-field-readonly')) return;
      let $hidden = $wrapper.find('.nsd-tag-value');
      let $input = $wrapper.find('.nsd-tag-input');
      let $dropdown = $wrapper.find('.nsd-tag-dropdown');
      let $placeholder = $wrapper.find('.nsd-tag-placeholder');

      // Chips are synced via _syncMultiChips (shared with setValue and the
      // options-rebuild path); chip edits fire `fieldchange` on the wrapper so
      // the generic dispatch updates values, dependents, summaries, onChange.

      // Click input → toggle dropdown
      $input.on('click', function (e) {
        // The remove affordance now holds an SVG, so e.target is that child,
        // not the span itself: match the ancestor instead of the target class.
        if (self.$(e.target).closest('.nsd-tag-chip-remove').length) return;
        $dropdown.toggle();
        if ($dropdown.is(':visible')) {
          $input.focus();
          // Close all other dropdowns
          self.$('.nsd-tag-dropdown').not($dropdown).hide();
          self._positionDropdown($wrapper, $dropdown);
          // Add search input on first open
          if (!$dropdown.find('.nsd-tag-search').length && $dropdown.find('.nsd-tag-option').length > 1) {
            let $search = self.$('<input type="text" class="nsd-tag-search" placeholder="Search...">');
            $dropdown.prepend($search);
            $search.on('input', function () {
              let q = self.$(this).val().toLowerCase();
              let visible = 0;
              $dropdown.find('.nsd-tag-option').each(function () {
                // Match the operator name only (data-label) - never the ⚠ glyph or the hidden message
                let match = (self.$(this).data('label') || self.$(this).text()).toLowerCase().indexOf(q) !== -1;
                self.$(this).toggle(match);
                if (match) visible++;
              });
              let $noRes = $dropdown.find('.nsd-tag-no-results-msg');
              if (q.length > 0 && visible === 0) {
                if (!$noRes.length) {
                  $noRes = self.$('<div class="nsd-tag-no-results nsd-tag-no-results-msg">No results</div>');
                  $dropdown.append($noRes);
                }
                $noRes.show();
              } else {
                $noRes.hide();
              }
            });
            $search.focus();
          }
        } else {
          // Reset search when closing
          let $search = $dropdown.find('.nsd-tag-search');
          if ($search.length) {
            $search.val('');
            $dropdown.find('.nsd-tag-option').show();
            $dropdown.find('.nsd-tag-no-results-msg').hide();
          }
        }
      });

      // Multi-select: close dropdown on blur
      // Remove chip click
      $input.on('click', '.nsd-tag-chip-remove', function () {
        let $chip = self.$(this).closest('.nsd-tag-chip');
        let val = $chip.data('val');
        let vals = [];
        try {
          vals = JSON.parse($hidden.val() || '[]');
        } catch (e) {
          vals = [];
        }
        let idx = vals.indexOf(String(val));
        if (idx !== -1) vals.splice(idx, 1);
        $hidden.val(JSON.stringify(vals));
        self._syncMultiChips($wrapper);
        $input.focus();
        $wrapper.trigger('fieldchange');
      });

      // Option click in dropdown
      $dropdown.on('click', '.nsd-tag-option', function () {
        let $opt = self.$(this);
        if ($opt.hasClass('disabled')) return; // on leave, can't toggle
        self._hideWarnTooltip();
        let val = $opt.data('val');
        let vals = [];
        try {
          vals = JSON.parse($hidden.val() || '[]');
        } catch (e) {
          vals = [];
        }
        let idx = vals.indexOf(String(val));
        if (idx !== -1) {
          vals.splice(idx, 1);
        } else {
          vals.push(String(val));
        }
        $hidden.val(JSON.stringify(vals));
        self._syncMultiChips($wrapper);
        $wrapper.trigger('fieldchange');
      });

      // Initial render
      self._syncMultiChips($wrapper);
    });

    // Close dropdowns on click outside
    if (!this._tagInputDocHandler) {
      this._tagInputDocHandler = true;
      this.$(document).on(`mousedown${this.ns}-tag`, function (e) {
        let $target = self.$(e.target);
        if (!$target.closest('.nsd-tag-input-wrapper').length) {
          self.$('.nsd-tag-dropdown').hide();
          self._hideWarnTooltip();
        }
      });
    }

    // Option-hint + summary hover tooltips (display-only; selection unchanged).
    // The dropdown's overflow-y clips CSS tooltips, so reuse the chart $tooltip
    // and position it at the cursor like showTooltip does. Option rows carry
    // data-hint-msg / data-hint-color; field summaries carry data-summary-msg
    // and data-summary-bg/data-summary-textcolor. Delegated, so they survive
    // dropdown rebuilds.
    if (!this._tagTooltipDocHandler) {
      this._tagTooltipDocHandler = true;
      this._$editor.on(`mouseenter${this.ns}-tagtip`, '.nsd-tag-option[data-hint-msg]', function (e) {
        const $opt = self.$(this);
        const msg = $opt.data('hint-msg');
        const color = $opt.data('hint-color') || '';
        const textColor = $opt.data('hint-textcolor') || '';
        if (msg) self._showWarnTooltip(e, msg, color, textColor);
      });
      this._$editor.on(`mouseenter${this.ns}-tagtip`, '.nsd-summary-warn', function (e) {
        const $sum = self.$(this);
        const msg = $sum.data('summary-msg');
        const bg = $sum.data('summary-bg') || '';
        const textColor = $sum.data('summary-textcolor') || '';
        if (msg) self._showWarnTooltip(e, msg, bg, textColor);
      });
      this._$editor.on(`mouseleave${this.ns}-tagtip`, '.nsd-tag-option, .nsd-summary-warn', function () {
        self._hideWarnTooltip();
      });
    }
  };

  /**
   * Position a dropdown when it opens: downward by default, flipping up only
   * when it would cross the editor popup's bottom edge ("bottom edge of the
   * screen"). Clamped left/top within the popup so it never overflows the
   * visible editor area (which avoids adding a scrollbar to
   * .nsd-editor-fields). Fixed positioning escapes any scroll/clip
   * container. Shared by single-select, multi-select and table-cell dropdowns.
   */
  EntryDialog.prototype._positionDropdown = function ($wrapper, $dropdown) {
    const $screen = this._$editor;
    const s = $screen && $screen[0] ? $screen[0].getBoundingClientRect() : null;
    const r = $wrapper[0].getBoundingClientRect();
    const w = Math.max($wrapper.outerWidth() || 0, 200);
    const dh = $dropdown.outerHeight() || 180;
    let left = s ? Math.max(s.left, Math.min(r.left, s.right - w)) : r.left;
    let top;
    if (!s || r.bottom + dh <= s.bottom) {
      top = r.bottom + 2; // downward
    } else {
      top = Math.max(s.top, r.top - dh - 2); // flip up, clamp to popup
    }
    $dropdown.css({ position: 'fixed', left: `${left}px`, top: `${top}px`, width: `${w}px` });
  };

  /**
   * Rebuild the option list + dropdown of a select/machine/multi-select field
   * from its (function) options resolved against the snapshot. The selection
   * is ALWAYS cleared first (a reload follows a changed dependency); the clear
   * fires the field's onChange like any effective setValue (visited-guarded)
   * so declared triggers cascade. Summaries refresh with the new selection.
   */
  EntryDialog.prototype._rebuildFieldOptions = function (field) {
    const fieldName = field.name;
    let options = field.options;
    if (typeof options === 'function') {
      try {
        options = options.call(this.$el && this.$el[0] ? this.$el[0] : null, { getValue: (n) => this.getValue(n) });
      } catch (e) {
        safeLog('error', `${MODULE_NAME}:options`, (e && e.message) || e);
        return;
      }
    }
    if (!Array.isArray(options)) options = [];

    // A reload always clears the field's selection: its options are re-derived
    // from a changed dependency (work center -> machine -> operators), so any
    // prior choice is stale by design. The clear is an effective value change
    // and fires the field's onChange (visited-guarded) so dependent chains
    // empty in turn.
    const current = this.getValue(fieldName);
    const cleared = this._normalizeFieldValue(field, '');
    const valChanged = !this._valuesEqual(current, cleared);
    if (valChanged) {
      this._editorValues[fieldName] = cleared;
      this._snapshotCache = null;
      this._editorDirty = true;
    }

    this._rebuildFieldDropdown(field, options, cleared);

    // The clear is an effective value change - fire onChange like any other
    // (the per-gesture visited set keeps cycles finite).
    if (valChanged && typeof field.onChange === 'function') {
      const visited = this._fieldChangeVisited || (this._fieldChangeVisited = new Set());
      if (!visited.has(String(fieldName))) {
        visited.add(String(fieldName));
        this._runOnChange(field, cleared, {});
      }
    }

    this._refreshFieldSummary(fieldName, cleared);
  };

  /**
   * Re-render a field's dropdown rows + selection in place: existing option
   * nodes are replaced (the dynamic search input and its handlers survive),
   * the hidden value and displayed label/chips sync to `value`.
   */
  EntryDialog.prototype._rebuildFieldDropdown = function (field, options, value) {
    const self = this;
    const $editor = this._$editor;
    if (!$editor || !$editor.length) return;
    const fieldName = field.name;
    const isMulti = field.type === 'multi-select';
    const $wrapper = $editor
      .find(isMulti ? '.nsd-tag-input-wrapper:not(.nsd-single-select)' : '.nsd-tag-input-wrapper.nsd-single-select')
      .filter(function () {
        return this.getAttribute('data-field-name') === fieldName;
      })
      .first();
    if (!$wrapper.length) return;

    const $dd = $wrapper.find('.nsd-tag-dropdown');
    $dd.find('.nsd-tag-option').remove();
    // Clear any previously rendered empty-state row too - a rebuild that now
    // has options must not leave the stale "No options available." message
    // beside the new rows (the transient search "No results" node shares the
    // class and is recreated on demand).
    $dd.find('.nsd-tag-no-results').remove();
    if (options.length === 0) {
      // Empty option list: render the empty-state row so the open dropdown has
      // a clear message instead of collapsing to a ~1px sliver.
      $dd.append('<div class="nsd-tag-no-results">No options available.</div>');
    } else {
      options.forEach(function (opt) {
        const n = self._normalizeOption(opt);
        const isSel = String(value) === n.val;
        $dd.append(
          self.$(
            self._buildOptionRowHtml(
              opt,
              n.val,
              n.text,
              isMulti ? (Array.isArray(value) ? value.indexOf(n.val) !== -1 : false) : isSel
            )
          )
        );
      });
    }

    if (isMulti) {
      const vals = Array.isArray(value) ? value.map(String) : [];
      $wrapper.find('.nsd-tag-value').val(JSON.stringify(vals));
      this._syncMultiChips($wrapper);
    } else {
      this._syncSelectValue($wrapper, value);
    }
  };

  /**
   * Sync the hidden value + displayed label of a single-select wrapper.
   */
  EntryDialog.prototype._syncSelectValue = function ($wrapper, value) {
    const self = this;
    const val = value == null ? '' : String(value);
    $wrapper.find('.nsd-select-value').val(val);
    let display = val;
    $wrapper.find('.nsd-tag-option').each(function () {
      const $opt = self.$(this);
      const isSel = String($opt.data('val')) === val;
      $opt.toggleClass('selected', isSel);
      if (isSel) display = $opt.data('label') || $opt.text().trim();
    });
    $wrapper.find('.nsd-select-label').text(display || '');
  };

  /**
   * Rebuild a multi-select wrapper's chips from its hidden JSON value (chips
   * render in selection order; values absent from the dropdown options render
   * as raw text - defensive, e.g. data carrying an id beyond the current
   * option list). Shared by the tag input initialization and setValue/rebuild
   * paths.
   */
  EntryDialog.prototype._syncMultiChips = function ($wrapper) {
    const self = this;
    const $hidden = $wrapper.find('.nsd-tag-value');
    const $input = $wrapper.find('.nsd-tag-input');
    const $dropdown = $wrapper.find('.nsd-tag-dropdown');
    const $placeholder = $wrapper.find('.nsd-tag-placeholder');
    let vals = [];
    try {
      vals = JSON.parse($hidden.val() || '[]');
    } catch (e) {
      vals = [];
    }
    $input.find('.nsd-tag-chip').remove();
    const optTextByVal = {};
    $dropdown.find('.nsd-tag-option').each(function () {
      const $opt = self.$(this);
      const optVal = String($opt.data('val'));
      optTextByVal[optVal] = $opt.data('label') || $opt.text().trim();
      const isSel = vals.indexOf(optVal) !== -1;
      $opt.toggleClass('selected', isSel);
    });
    vals.forEach(function (val) {
      const raw = String(val);
      // Values absent from the dropdown options (e.g. carried in data)
      // render as raw-text chips.
      const optText = optTextByVal[raw] !== undefined ? optTextByVal[raw] : raw;
      const $chip = self.$(
        `<span class="nsd-tag-chip" data-val="${escapeHtml(raw)}"><span class="nsd-tag-chip-text">${escapeHtml(optText)}</span><span class="nsd-tag-chip-remove" role="button" tabindex="0" title="Remove" aria-label="Remove">${CLOSE_ICO_SVG}</span></span>`
      );
      $input.find('.nsd-tag-placeholder').before($chip);
    });
    $placeholder.toggle(vals.length === 0);
  };

  /**
   * The merged snapshot passed to options/summary/onChange consumers: the
   * editor's base data overlaid with the current in-editor values,
   * so every consumer sees the state as-of-now (e.g. a just-picked machineId).
   */
  EntryDialog.prototype._editorSnapshot = function () {
    // Cache the composed snapshot until an in-editor value changes; each caller
    // receives its own shallow top-level copy (distinct object, shared nested
    // references). Nested refs stay valid because the editor reassigns
    // arrays/dates on change rather than mutating them in place.
    if (this._snapshotCache == null) {
      const base = this._currentData || {};
      const snapshot = this.$.extend({}, base);
      Object.keys(this._editorValues || {}).forEach(function (key) {
        const v = this._editorValues[key];
        if (Array.isArray(v)) snapshot[key] = v.slice();
        else if (v instanceof Date) snapshot[key] = new Date(v.getTime());
        else if (v && typeof v === 'object') snapshot[key] = this.$.extend({}, v);
        else snapshot[key] = v;
      }, this);
      this._snapshotCache = snapshot;
    }
    return this.$.extend({}, this._snapshotCache);
  };

  EntryDialog.prototype.getValue = function (fieldName) {
    if (this._editorValues && this._editorValues[fieldName] !== undefined) {
      const v = this._editorValues[fieldName];
      if (Array.isArray(v)) return v.slice();
      if (v instanceof Date) return new Date(v.getTime());
      return v;
    }
    if (this._currentData && this._currentData[fieldName] !== undefined) {
      return this._currentData[fieldName];
    }
    return null;
  };

  /**
   * Set a field's value programmatically and commit it through the change
   * pipeline (DOM write + values map + dependent options + summary + onChange,
   * unless opts.ignoreFieldChange suppresses the target's own onChange). Works
   * on every field type, including read-only static targets. A no-op when the
   * value is unchanged. Chainable.
   */
  EntryDialog.prototype.setValue = function (fieldName, value, opts) {
    opts = opts || {};
    const field = this._getLayoutField(fieldName);
    if (!field) return this;
    const type = field.type;
    const $editor = this._$editor;
    if (!$editor || !$editor.length) return this;

    const normalized = this._normalizeFieldValue(field, value);
    const self = this;
    const findByName = function ($collection) {
      return $collection.filter(function () {
        return this.getAttribute('data-field-name') === fieldName;
      });
    };
    // A table replacement is compared with the rows the DOM holds right now, so a
    // reordering (even one that only moves a value-less row) or a flag change
    // still repaints. While an inline commit holds its guard those rows are its
    // staged rows - the published baseline is not touched until it finishes. Only
    // the flagless rows reach the change pipeline.
    const mode = type === 'table' ? this._tableModes(field) : null;
    const isSelectable = !!(mode && mode.selectable);
    const $tableField = type === 'table' ? findByName($editor.find('.nsd-table-field')).first() : null;
    const published = isSelectable ? this._neutralTableRows(normalized) : normalized;
    const staged = type === 'table' && this._isTableGuarded(fieldName) ? this._tableStagedRows[String(fieldName)] : null;
    const committed = isSelectable
      ? staged || this._readTableRows($tableField)
      : staged || this._editorValues[fieldName];
    if (this._valuesEqual(committed, normalized)) return this;
    // The entries a table rebuild actually renders, in rendered order. The
    // rebuild loop skips array holes, so this is the present entries compacted -
    // collected here because a guarded write stages exactly these rows.
    const renderedRows = [];

    if (type === 'select') {
      const $wrapper = findByName($editor.find('.nsd-tag-input-wrapper.nsd-single-select')).first();
      if ($wrapper.length) this._syncSelectValue($wrapper, normalized);
    } else if (type === 'multi-select') {
      const $wrapper = findByName($editor.find('.nsd-tag-input-wrapper:not(.nsd-single-select)')).first();
      if ($wrapper.length) {
        const vals = Array.isArray(normalized) ? normalized : [];
        $wrapper.find('.nsd-tag-value').val(JSON.stringify(vals));
        this._syncMultiChips($wrapper);
      }
    } else if (type === 'checkbox') {
      findByName($editor.find('.nsd-checkbox-input')).prop('checked', !!normalized);
    } else if (type === 'checkbox-group') {
      const sel = Array.isArray(normalized) ? normalized.map(String) : [];
      findByName($editor.find('.nsd-cb-group-item')).each(function () {
        self.$(this).prop('checked', sel.indexOf(String(self.$(this).data('val'))) !== -1);
      });
    } else if (type === 'table') {
      const $field = $tableField;
      if ($field.length) {
        const cols = Array.isArray(field.columns) ? field.columns : [];
        const rowsArr = Array.isArray(normalized) ? normalized : [];
        // Snapshot the rows - values and flags - so a rejected field validate can
        // restore both as a unit. An inline commit keeps ONE pre-edit snapshot for
        // its whole publication, so a guarded write never overwrites it.
        if (isSelectable && !this._isTableGuarded(fieldName)) {
          this._tableRollbackSnapshots[String(fieldName)] = this._readTableRows($field);
        }
        let rowsHtml = '';
        // Opted-in tables (selection, a real inline column, or search) rebuild rows
        // with their index so column resolvers see the same ctx.rowIndex the initial
        // render gives them.
        const passRowIndex = isSelectable || this._hasInlineColumn(mode, cols) || mode.search;
        rowsArr.forEach(function (entry, index) {
          rowsHtml += this._buildTableRowHtml(cols, entry || {}, field, false, passRowIndex ? index : undefined);
          renderedRows.push(entry);
        }, this);
        $field.find('.nsd-table-rows').html(rowsHtml);
        // The rebuild drops the row that was being edited, so its draft record must
        // not outlive it - a stale index would mislead the next active row.
        this._clearLiveColumnDraft(fieldName);
        $field.find('.nsd-field-invalid').removeClass('nsd-field-invalid');
        this._applyTableFilter($field);
      }
    } else {
      // text / textarea / numeric / date / datetime: write the input value.
      const $input = findByName($editor.find('.nsd-editor-field')).first();
      if ($input.length) {
        let inputVal = normalized;
        if ((type === 'date' || type === 'datetime') && inputVal instanceof Date) {
          inputVal = type === 'date' ? toLocalDateStr(inputVal) : this._toDatetimeLocal(inputVal);
        } else if (type === 'time') {
          inputVal = inputVal !== '' && inputVal != null ? this._formatTime(inputVal, field) : '';
        } else if (this._isNumericType(type) && inputVal !== '' && inputVal != null) {
          inputVal = this._formatNumber(inputVal, type, field);
        }
        $input.val(inputVal == null ? '' : String(inputVal));
      } else {
        // Read-only static target: update the text in place.
        const $static = findByName($editor.find('.nsd-field-readonly')).first();
        if ($static.length) {
          const display =
            normalized == null || normalized === ''
              ? ''
              : Array.isArray(normalized)
                ? normalized.join(', ')
                : String(normalized);
          $static.html(display ? escapeHtml(display) : '&nbsp;');
        }
      }
    }

    // An inline commit holds a per-table publication guard: its writes write the
    // DOM and stage the rows, and the commit publishes once when it releases.
    if (type === 'table' && this._isTableGuarded(fieldName)) {
      // Stage the rows the rebuild above rendered, so a later
      // ctx.setTableValue / ctx.setRowSelected index addresses the row it just
      // rendered instead of landing in a hole and shifting every row after it.
      this._tableStagedRows[String(fieldName)] = renderedRows;
      return this;
    }
    this._processFieldChange(fieldName, published, { ignoreFieldChange: opts.ignoreFieldChange === true });
    return this;
  };

  /**
   * Rebuild one field's options against the live editor snapshot: re-resolve,
   * clear the selection, re-render the dropdown and refresh the summary. This
   * is the consumer-declared trigger - a driver
   * field's onChange calls reloadOptions('<dependent>') when the dependent
   * options must follow (e.g. machine -> operators).
   */
  EntryDialog.prototype.reloadOptions = function (fieldName) {
    const field = this._getLayoutField(fieldName);
    if (field) {
      this._rebuildFieldOptions(field);
      this._refreshFieldUi();
      return this;
    }
    // table column case
    const fields =
      this._activeFormLayout && Array.isArray(this._activeFormLayout.fields) ? this._activeFormLayout.fields : [];
    for (let i = 0; i < fields.length; i++) {
      const tbl = fields[i];
      if (tbl && tbl.type === 'table' && Array.isArray(tbl.columns)) {
        const col = tbl.columns.find(function (c) {
          return c && c.name === fieldName;
        });
        if (col) {
          this._rerenderTableField(tbl);
          this._refreshFieldUi();
          return this;
        }
      }
    }
    this._refreshFieldUi();
    return this;
  };

  /**
   * Re-render a table field's rows so their options re-resolve against the
   * live snapshot. A still-active row is auto-committed first (like OK / row
   * switch) so its edits are not lost; if it is invalid the row stays active.
   */
  EntryDialog.prototype._rerenderTableField = function (field) {
    if (!this._$editor || !field) return;
    const self = this;
    const $field = this._$editor
      .find('.nsd-table-field')
      .filter(function () {
        return this.getAttribute('data-field-name') === String(field.name);
      })
      .first();
    if (!$field || !$field.length) return;
    const $active = $field.find('.nsd-table-rows .nsd-table-row.active').first();
    if ($active.length) {
      const read = this._readTableRowInputs($active, Array.isArray(field.columns) ? field.columns : []);
      if (!read.anyValue) {
        $active.remove();
      } else if (this._commitTableRow($active, { noDispatch: true }) === 'invalid') {
        return; // keep the invalid row active for the user to fix
      }
    }
    const cols = Array.isArray(field.columns) ? field.columns : [];
    const rows = [];
    $field.find('.nsd-table-rows .nsd-table-row-value').each(function () {
      let entry = {};
      try {
        entry = JSON.parse(self.$(this).val() || '{}');
      } catch (e) {
        entry = {};
      }
      rows.push(entry);
    });
    let rowsHtml = '';
    // Restore the table empty-state when empty and non-addable/readonly (so a
    // reload that empties the table keeps the "No records available." placeholder).
    const isTableReadonly =
      (field && this._resolveProp(field.readonly, this._buildCtx()) === true) ||
      (this._activeFormLayout && this._activeFormLayout.view === true);
    if (rows.length === 0 && (isTableReadonly || field.allowAdd === false)) {
      rowsHtml += '<div class="nsd-table-empty">No records available.</div>';
    }
    const rebuildMode = this._tableModes(field);
    const passRowIndex = this._hasInlineColumn(rebuildMode, cols) || rebuildMode.search;
    rows.forEach(function (entry, index) {
      rowsHtml += self._buildTableRowHtml(cols, entry || {}, field, false, passRowIndex ? index : undefined);
    });
    $field.find('.nsd-table-rows').html(rowsHtml);
    // The rebuild drops the row that was being edited (its draft record with it).
    this._clearLiveColumnDraft(field.name);
    $field.find('.nsd-field-invalid').removeClass('nsd-field-invalid');
    this._applyTableFilter($field);
    // Single dispatch for the whole reload so dependents/summary/onChange see
    // the latest rows; a no-op when the committed rows did not change. An
    // in-flight inline commit publishes once itself, so the rebuild it triggers
    // from a column callback stays silent.
    if (!this._isTableGuarded(field.name)) this._dispatchTableFieldChange(field.name);
  };

  /**
   * Run a field's onChange callback with the consumer context. Any throw is
   * logged and swallowed so one bad handler never breaks the editor. onChange
   * fires on direct user edits AND on effective setValue changes (cascade),
   * guarded by the per-gesture visited set; ignoreFieldChange opts out.
   */
  EntryDialog.prototype._buildCtx = function (extra) {
    const self = this;
    const values = this._editorSnapshot ? this._editorSnapshot() : {};
    const base = {
      values: values,
      value: undefined,
      getValue: function (n) {
        // While an inline commit holds its guard, that table's reads see the
        // committed edit it already wrote (the baseline is not touched).
        const staged = n == null ? null : self._tableStagedRows[String(n)];
        if (staged) return staged.slice();
        return self.getValue(n);
      },
      setValue: function (n, v, o) {
        return self.setValue(n, v, o);
      },
      getTableValue: function (table, col, idx) {
        const row = self._tableRowAt(table, idx);
        return row ? row[col] : null;
      },
      setTableValue: function (table, col, val, idx) {
        const arr = self._tableValueSource(table);
        if (!Array.isArray(arr) || idx < 0 || idx >= arr.length) return self;
        const copy = arr.slice();
        const row = Object.assign({}, copy[idx] || {});
        row[col] = val;
        copy[idx] = row;
        return self.setValue(table, copy);
      },
      setRowSelected: function (table, idx, flag) {
        return self.setRowSelected(table, idx, flag);
      },
    };
    // reloadOptions is a select-field-only concern - attach it only when the
    // scoped field is a select/multi-select (resolved by name).
    if (extra && extra.name != null) {
      const fld = this._getLayoutField(extra.name);
      const ftype = fld ? fld.type : null;
      if (ftype === 'select' || ftype === 'multi-select') {
        base.reloadOptions = function (n) {
          return self.reloadOptions(n);
        };
      }
    }
    if (extra) Object.assign(base, extra);
    return base;
  };

  /**
   * The rows a table-scoped ctx reads and writes. A selection-effective table
   * reads its committed DOM rows - the only place the per-row `selected` flags
   * live - once its rows are mounted, so a cell-level write keeps every flag
   * and its true index. While the table is still being built (its column
   * resolvers run before the markup is mounted) it keeps reading the working
   * value, exactly as before.
   */
  EntryDialog.prototype._tableValueSource = function (tableName) {
    if (tableName == null) return null;
    // The staged rows of an in-flight inline commit win: the commit publishes
    // once, after its column callback returns.
    const staged = this._tableStagedRows[String(tableName)];
    if (staged) return staged;
    const field = this._getLayoutField(String(tableName));
    const mode = field && field.type === 'table' ? this._tableModes(field) : null;
    if (mode && mode.selectable) {
      const $field = this._findTableField(tableName);
      if ($field.length) return this._readTableRows($field);
      // Before the table's markup is mounted a first-render resolver sees the raw
      // seed - flags and blank rows intact - exactly what it saw before selection
      // existed. The published baseline stays flagless.
      const seed = this._tableSeedRows[String(tableName)];
      if (Array.isArray(seed)) return seed.slice();
    }
    const value = this.getValue(String(tableName));
    return Array.isArray(value) ? value : null;
  };

  /**
   * One table row for a single-cell read, without parsing every row: the staged
   * row of an in-flight inline commit, else the indexed committed row once the
   * table is mounted, else the raw seed / working value.
   */
  EntryDialog.prototype._tableRowAt = function (tableName, idx) {
    if (tableName == null || !(idx >= 0)) return null;
    const staged = this._tableStagedRows[String(tableName)];
    if (staged) return idx < staged.length ? staged[idx] : null;
    const field = this._getLayoutField(String(tableName));
    const mode = field && field.type === 'table' ? this._tableModes(field) : null;
    if (mode && mode.selectable) {
      const $field = this._findTableField(tableName);
      if ($field.length) {
        // Read the indexed child of the rows container directly: one element, one
        // JSON parse, no full row collection per resolver call.
        const $rows = $field.find('.nsd-table-rows');
        const el = $rows.length ? $rows[0].children[idx] : null;
        if (!el) return null;
        const $row = this.$(el);
        return $row.hasClass('nsd-table-row') ? this._readTableRowValue($row) : null;
      }
      const seed = this._tableSeedRows[String(tableName)];
      return Array.isArray(seed) && idx < seed.length ? seed[idx] : null;
    }
    const value = this.getValue(String(tableName));
    if (!Array.isArray(value) || idx >= value.length) return null;
    return value[idx];
  };

  /**
   * Per-table publication guard for an inline auto-commit. While it is held for
   * a table, setValue writes the DOM but skips the change pipeline (staging the
   * rows instead), a nested table rebuild skips its own dispatch, and the ctx
   * reads the staged rows. The commit publishes exactly once after its column
   * callback returns, so the comparison baseline (_editorValues) is never
   * touched in between.
   */
  EntryDialog.prototype._holdTableGuard = function (tableName) {
    if (tableName == null) return;
    if (!this._tableGuard) this._tableGuard = new Set();
    this._tableGuard.add(String(tableName));
  };

  EntryDialog.prototype._releaseTableGuard = function (tableName) {
    if (!this._tableGuard || tableName == null) return;
    this._tableGuard.delete(String(tableName));
  };

  EntryDialog.prototype._isTableGuarded = function (tableName) {
    return tableName != null && !!this._tableGuard && this._tableGuard.has(String(tableName));
  };

  EntryDialog.prototype._resolveProp = function (prop, ctx) {
    if (typeof prop === 'function') {
      try {
        return prop(ctx);
      } catch (e) {
        safeLog('error', `${MODULE_NAME}:resolveProp`, (e && e.message) || e);
        return null;
      }
    }
    return prop;
  };

  EntryDialog.prototype._normalizeFieldValue = function (field, value) {
    const type = field && field.type;
    if (value == null) value = '';
    if (type === 'multi-select' || type === 'checkbox-group') {
      if (Array.isArray(value)) return value.map(String);
      return value ? [String(value)] : [];
    }
    if (type === 'checkbox') {
      return value === true || value === 1 || value === '1' || value === 'true' || value === 'T';
    }
    if (this._isNumericType(type)) {
      return this._parseNumber(value, type, field);
    }
    if (type === 'time') {
      return this._parseTime(value, field);
    }
    if (type === 'table') {
      return Array.isArray(value) ? value : [];
    }
    if (type === 'select') {
      return value == null ? '' : String(value);
    }
    return value;
  };

  /**
   * Deep-ish equality for editor values: primitives by value, Dates by time,
   * arrays/objects by JSON (order-sensitive, which is correct for multi-select
   * selection order and table rows).
   */
  EntryDialog.prototype._valuesEqual = function (a, b) {
    if (a === b) return true;
    if (Array.isArray(a) || Array.isArray(b)) {
      return JSON.stringify(a || []) === JSON.stringify(b || []);
    }
    if (a && b && typeof a === 'object' && typeof b === 'object') {
      if (a instanceof Date || b instanceof Date) {
        const da = a instanceof Date ? a.getTime() : parseZoneDate(a).getTime();
        const db = b instanceof Date ? b.getTime() : parseZoneDate(b).getTime();
        if (!isNaN(da) && !isNaN(db)) return da === db;
      }
      return JSON.stringify(a) === JSON.stringify(b);
    }
    return String(a) === String(b);
  };

  /**
   * Central change pipeline. Every user edit (via the delegated change/fieldchange
   * handlers) and every effective setValue lands here: normalize + store the
   * value, propagate to dependent options (auto re-resolve + stale pruning),
   * refresh summaries, then fire the field's onChange unless suppressed by the
   * gesture's visited set or ignoreFieldChange. No-op when the value did not
   * actually change.
   */
  EntryDialog.prototype._processFieldChange = function (fieldName, rawValue, opts) {
    opts = opts || {};
    const field = this._getLayoutField(fieldName);
    if (!field) return;
    const normalized = this._normalizeFieldValue(field, rawValue);
    const prev = this._editorValues[fieldName];
    if (this._valuesEqual(prev, normalized)) {
      // A publication whose flagless rows equal the baseline is not a value
      // change, but a selection it wrote during the inline commit was still a
      // change to keep on discard. No validation runs here, so nothing can
      // reject it: the pending record is consumed as dirty. A rejected
      // publication drops its record instead (see _commitTableCellInline).
      if (field.type === 'table' && this._tablePendingSelection[String(fieldName)]) {
        delete this._tablePendingSelection[String(fieldName)];
        this._editorDirty = true;
      }
      return;
    }

    if (typeof field.validate === 'function') {
      const vCtx = this._buildCtx({ name: fieldName, value: normalized });
      let ok = true;
      try {
        ok = field.validate(normalized, vCtx);
      } catch (e) {
        safeLog('error', `${MODULE_NAME}:validate`, (e && e.message) || e);
        ok = true;
      }
      if (!ok) {
        this._revertFieldDom(fieldName, prev);
        return;
      }
    }

    this._editorValues[fieldName] = normalized;
    this._snapshotCache = null;
    this._editorDirty = true;

    const visited = this._fieldChangeVisited || (this._fieldChangeVisited = new Set());
    const alreadyFired = visited.has(String(fieldName));
    visited.add(String(fieldName));

    // Dependent options are NOT re-resolved here - rebuilds are consumer-owned:
    // a field's onChange calls ctx.reloadOptions('<dependent>') explicitly.
    this._refreshFieldSummary(fieldName, normalized);
    this._refreshFieldUi();

    if (typeof field.onChange === 'function' && !alreadyFired && opts.ignoreFieldChange !== true) {
      this._runOnChange(field, normalized, opts);
    }
  };

  /**
   * Entry point for direct user edits: starts a fresh per-gesture visited set
   * so cascades (setValue -> onChange -> setValue) fire each field at most once
   * per gesture and cycles are cut.
   */
  EntryDialog.prototype._onUserFieldChange = function (fieldName, rawValue) {
    // A dispatch nested inside an inline publication belongs to that gesture: a
    // nested rebuild of another table must not restart the visited set, or a
    // driver the column callback already ran would run again.
    if (!this._inlinePublication) this._fieldChangeVisited = new Set();
    this._processFieldChange(fieldName, rawValue, {});
  };

  EntryDialog.prototype._runOnChange = function (field, value, opts) {
    const ctx = this._buildCtx({ name: field.name, value: value });
    try {
      field.onChange.call(this.$el && this.$el[0] ? this.$el[0] : null, ctx);
    } catch (e) {
      safeLog('error', `${MODULE_NAME}:onChange`, (e && e.message) || e);
    }
  };

  EntryDialog.prototype._revertFieldDom = function (fieldName, prevValue) {
    if (!this._$editor || !this._$editor.length) return;
    const field = this._getLayoutField(fieldName);
    if (!field) return;
    const type = field.type;
    const self = this;
    const $editor = this._$editor;
    const findByName = function ($col) {
      return $col.filter(function () {
        return this.getAttribute('data-field-name') === String(fieldName);
      });
    };
    if (type === 'select') {
      const $w = findByName($editor.find('.nsd-tag-input-wrapper.nsd-single-select')).first();
      if ($w.length) self._syncSelectValue($w, prevValue != null ? String(prevValue) : '');
    } else if (type === 'multi-select') {
      const $w = findByName($editor.find('.nsd-tag-input-wrapper:not(.nsd-single-select)')).first();
      if ($w.length) {
        const arr = Array.isArray(prevValue) ? prevValue : prevValue ? [String(prevValue)] : [];
        $w.find('.nsd-tag-value').val(JSON.stringify(arr.map(String)));
        self._syncMultiChips($w);
      }
    } else if (
      type === 'text' ||
      type === 'textarea' ||
      type === 'date' ||
      type === 'datetime' ||
      type === 'time' ||
      this._isNumericType(type)
    ) {
      const $inp = findByName($editor.find('.nsd-editor-field')).first();
      if ($inp.length) {
        let v = prevValue != null ? String(prevValue) : '';
        if ((type === 'date' || type === 'datetime') && prevValue instanceof Date) {
          v = type === 'date' ? toLocalDateStr(prevValue) : self._toDatetimeLocal(prevValue);
        } else if (type === 'time') {
          v = prevValue != null && prevValue !== '' ? self._formatTime(prevValue, field) : '';
        } else if (this._isNumericType(type) && prevValue !== '' && prevValue != null) {
          v = self._formatNumber(prevValue, type, field);
        }
        $inp.val(v);
      }
    } else if (type === 'checkbox') {
      findByName($editor.find('.nsd-checkbox-input')).prop('checked', !!prevValue);
    } else if (type === 'checkbox-group') {
      const arr = Array.isArray(prevValue) ? prevValue.map(String) : [];
      $editor.find('.nsd-checkbox-group').each(function () {
        if (this.getAttribute('data-field-name') !== String(fieldName)) return;
        self
          .$(this)
          .find('.nsd-cb-group-item')
          .each(function () {
            const v = String(self.$(this).data('val'));
            self.$(this).prop('checked', arr.indexOf(v) !== -1);
          });
      });
    } else if (type === 'table') {
      const $field = findByName($editor.find('.nsd-table-field')).first();
      if ($field.length) {
        const cols = Array.isArray(field.columns) ? field.columns : [];
        // A rejected table write restores the values AND the selection flags of
        // the state right before the write (even when the rejected replacement
        // reordered the rows).
        const snapshot = self._tableRollbackSnapshots[fieldName];
        delete self._tableRollbackSnapshots[fieldName];
        let rowsHtml = '';
        const rowsArr = Array.isArray(snapshot) ? snapshot : Array.isArray(prevValue) ? prevValue : [];
        const rollbackMode = self._tableModes(field);
        const passRowIndex = self._hasInlineColumn(rollbackMode, cols) || rollbackMode.search;
        rowsArr.forEach(function (entry, index) {
          rowsHtml += self._buildTableRowHtml(cols, entry || {}, field, false, passRowIndex ? index : undefined);
        });
        $field.find('.nsd-table-rows').html(rowsHtml);
        // The rebuild drops the row that was being edited (its draft record with it).
        self._clearLiveColumnDraft(fieldName);
        if (
          rowsArr.length === 0 &&
          (field.readonly === true ||
            (self._activeFormLayout && self._activeFormLayout.view === true) ||
            field.allowAdd === false)
        ) {
          if (!$field.find('.nsd-table-empty').length)
            $field.find('.nsd-table-rows').html('<div class="nsd-table-empty">No records available.</div>');
        }
        self._applyTableFilter($field);
      }
    }
  };

  /**
   * Build operator dropdown content: availability check + options + summary.
   * Returns { dropdownHtml, summaryHtml }.
   */
  EntryDialog.prototype._saveEditor = function () {
    const data = this._currentData;
    if (!data) {
      this.closeEditor();
      return;
    }
    // Validate required fields before applying changes (no undo entry on failure)
    const layout = this._activeFormLayout;
    const requiredConfig = layout && Array.isArray(layout.fields) ? layout.fields : [];
    let invalid = null;
    for (const f of requiredConfig) {
      if (!f) continue;
      const fvCtx = this._buildCtx({ name: f.name, value: this.getValue(f.name) });
      // Resolve required/readonly/visible at runtime (functions allowed) so a
      // visible+required+empty field alerts, while a hidden one never gates Save.
      if (this._resolveProp(f.required, fvCtx) !== true) continue;
      if (this._resolveProp(f.readonly, fvCtx) === true) continue;
      if (f.visible != null && this._resolveProp(f.visible, fvCtx) === false) continue;
      const $el = this._$editor.find(`[data-field-name="${f.name}"]`).first();
      let val;
      if ($el.hasClass('nsd-editor-field')) {
        val = $el.val();
      } else if ($el.hasClass('nsd-tag-input-wrapper')) {
        const $tag = $el.find('.nsd-tag-value');
        if ($tag.length) {
          try {
            val = JSON.parse($tag.val() || '[]');
          } catch (e) {
            val = [];
          }
        } else {
          val = $el.find('.nsd-select-value').val();
        }
      } else {
        continue; // element not rendered
      }
      if (val == null || val === '' || (Array.isArray(val) && val.length === 0)) {
        invalid = f;
        break;
      }
    }
    if (invalid) {
      this._$editor.find(`[data-field-name="${invalid.name}"]`).first().addClass('nsd-field-invalid');
      alert(`${invalid.label || invalid.name} is required`);
      return;
    }

    let self = this;

    // Commit a still-active row before reading (its edits live in the inputs)
    const $activeRow = this._$editor.find('.nsd-table-rows .nsd-table-row.active').first();
    if ($activeRow.length) {
      const cfg = this._getTableConfig($activeRow);
      const read = this._readTableRowInputs($activeRow, cfg.columns);
      $activeRow.find('.nsd-table-row-value').val(JSON.stringify(read.row));
    }

    // Validate table fields: field-level `required` (at least one non-empty
    // row) and column-level `required` (every non-empty row fills the column).
    // Fully empty rows are skipped. Rows are read from the committed hidden
    // values (a still-active row was auto-committed just above).
    const tableConfig = (layout && Array.isArray(layout.fields) ? layout.fields : []).filter(function (f) {
      return f && f.type === 'table';
    });
    for (let ti = 0; ti < tableConfig.length; ti++) {
      const tf = tableConfig[ti];
      const $tf = this._$editor.find(`[data-field-name="${tf.name}"].nsd-table-field`).first();
      if (!$tf.length) continue;
      const mode = this._tableModes(tf);
      // A selection-effective table validates only the rows it returns; a table
      // with an inline column validates every non-empty row (both resolve each
      // column's `required`, so a function-valued one gates Save too). Every
      // other table keeps the legacy literal `col.required === true` gate on
      // every non-empty row.
      const resolvesRequired = mode.selectable || this._hasInlineColumn(mode, tf.columns);
      const rows = [];
      this._readTableRows($tf).forEach(function (row, index) {
        if (self._tableRowHasValue(row, mode.selectable)) rows.push({ row: row, index: index });
      });
      const targets = mode.selectable
        ? rows.filter(function (entry) {
            return entry.row.selected === true;
          })
        : rows;
      let invalid = null;
      for (let ri = 0; ri < targets.length && !invalid; ri++) {
        const target = targets[ri];
        for (const col of tf.columns || []) {
          const dk = this._colKey(col);
          let isRequired;
          if (resolvesRequired) {
            // A hidden column has no control, so its value comes from the committed
            // row; the approved gate does not exempt it - a hidden required column
            // gates the rows that would be returned, exactly like a visible one.
            const colCtx = this._buildCtx({
              table: tf.name,
              column: col.name,
              rowIndex: target.index,
              value: target.row[dk],
            });
            isRequired = this._resolveProp(col.required, colCtx) === true;
          } else {
            isRequired = col.required === true;
          }
          if (!isRequired) continue;
          const v = target.row[dk];
          // The new modes treat null as missing too (a checked row or a non-empty
          // inline row must not pass with a null in a required column); the legacy
          // literal gate keeps its exact check.
          const isMissing = v === undefined || v === '' || (resolvesRequired && v === null);
          if (isMissing) {
            invalid = { label: tf.label || tf.name, colLabel: col.label || dk };
            break;
          }
        }
      }
      if (!invalid && tf.required === true && targets.length === 0) {
        invalid = { label: tf.label || tf.name, colLabel: '' };
      }
      if (invalid) {
        this._$editor.find(`[data-field-name="${tf.name}"].nsd-table-field`).first().addClass('nsd-field-invalid');
        alert(`${invalid.label || tf.name}${invalid.colLabel ? `: ${invalid.colLabel}` : ''} is required`);
        return;
      }
    }

    // Parse number fields (strip formatting); skip read-only static spans (inputs only)
    this._$editor.find('.nsd-number-field').each(function () {
      if (!self.$(this).is('input')) return;
      const $inp = self.$(this);
      const raw = $inp.val();
      const numType = $inp.attr('data-numtype') || 'decimal';
      const field = numType === 'currency' ? { decimalPlaces: $inp.attr('data-decimal-places') } : null;
      const cleaned = self._parseNumber(raw, numType, field);
      $inp.val(cleaned === '' ? '' : self._formatNumber(cleaned, numType, field));
    });

    // Build an updated COPY of the current data - never mutate it in place; the
    // edited field values below are merged onto the copy for the save payload.
    const updatedData = self.$.extend({}, data);

    // Save regular fields (text, number, textarea) and select values (from hidden)
    this._$editor.find('.nsd-editor-field').each(function () {
      // Read-only fields are never written back
      if (self.$(this).prop('readonly')) return;
      let fieldName = self.$(this).data('field-name');
      if (!fieldName) return; // skip table-cell inputs (have no data-field-name)
      let val = self.$(this).val();

      if (self.$(this).data('field-type') === 'date' || self.$(this).data('field-type') === 'datetime') {
        // Date fields: parse the input string back into a Date (empty -> null)
        updatedData[fieldName] = val ? parseZoneDate(val) : null;
      } else if (self.$(this).data('field-type') === 'time') {
        // Time fields: normalize to canonical 24h HH:MM (empty -> '')
        updatedData[fieldName] = self._parseTime(val, self._getLayoutField(fieldName));
      } else {
        updatedData[fieldName] = val;
      }
    });

    // Save single checkbox fields (boolean)
    this._$editor.find('.nsd-checkbox-input').each(function () {
      const fieldName = self.$(this).data('field-name');
      if (fieldName) updatedData[fieldName] = self.$(this).prop('checked') === true;
    });

    // Save checkbox-group fields (array of selected option ids; [] if none)
    this._$editor.find('.nsd-checkbox-group').each(function () {
      const fieldName = self.$(this).data('field-name');
      const vals = [];
      self
        .$(this)
        .find('.nsd-cb-group-item:checked')
        .each(function () {
          vals.push(self.$(this).data('val'));
        });
      updatedData[fieldName] = vals;
    });

    // Save select values from hidden inputs
    this._$editor.find('.nsd-select-value').each(function () {
      const fieldName = self.$(this).data('field-name');
      if (!fieldName) return; // table-cell selects carry only data-col-key
      updatedData[fieldName] = self.$(this).val() || null;
    });

    // Save tag input fields (multi-select / operators)
    this._$editor.find('.nsd-tag-input-wrapper').each(function () {
      if (self.$(this).hasClass('nsd-single-select')) return;
      if (self.$(this).hasClass('nsd-field-readonly')) return;
      let fieldName = self.$(this).data('field-name');
      let $hidden = self.$(this).find('.nsd-tag-value');
      let vals = [];
      try {
        vals = JSON.parse($hidden.val() || '[]');
      } catch (e) {
        vals = [];
      }
      updatedData[fieldName] = vals;
    });

    // Save table fields (arrays of row objects): read the committed hidden row
    // values; rows with no values at all are dropped. A selection-effective
    // table returns only its checked rows, each carrying `selected: true`;
    // every other table returns every non-empty row unchanged.
    this._$editor.find('.nsd-table-field').each(function () {
      const fieldName = self.$(this).attr('data-field-name');
      const tf = self._getLayoutField(fieldName);
      const mode = self._tableModes(tf);
      const rows = self._readTableRows(self.$(this)).filter(function (row) {
        return self._tableRowHasValue(row, mode.selectable);
      });
      if (!mode.selectable) {
        updatedData[fieldName] = rows;
        return;
      }
      const checked = rows
        .filter(function (row) {
          return row.selected === true;
        })
        .map(function (row) {
          return Object.assign({}, row, { selected: true });
        });
      updatedData[fieldName] = checked;
    });

    return this._resolveCommit(updatedData);
  };
  // ---- Modal-specific editor hooks ----

  // A custom-button click: the `result` value decides the action.
  //   - With a defined `result` it funnels through the validation + commit
  //     pipeline (reused _saveEditor), emitting success(result, mergedValueObj).
  //   - With no `result` (undefined/null) it does NOT commit - it just closes,
  //     emitting success(null, {}) with an empty valueObj and no validation.
  EntryDialog.prototype._handleCustomAction = function (btnDef) {
    const hasResult = btnDef && btnDef.result != null;
    if (hasResult) {
      this._saveEditorResult = btnDef.result;
      this._saveEditor();
    } else {
      this._pendingResult = [null, {}];
      this.closeEditor();
    }
  };

  // _saveEditor funnels the collected merged object here. It marks the pending
  // result for the closeEditor wrapper, then closes; the wrapper delivers it as
  // success(code, valueObj) and tears the modal down. The code is the custom
  // button's `result` (set in _handleCustomAction before this runs).
  EntryDialog.prototype._resolveCommit = function (result) {
    const code = this._saveEditorResult;
    this._saveEditorResult = null; // reset for next open/commit
    this._pendingResult = [code, result];
    this.closeEditor();
  };

  /**
   * True when a field/column type is one of the supported numeric types.
   */
  EntryDialog.prototype._isNumericType = function (type) {
    return type === 'decimal' || type === 'integer' || type === 'currency';
  };

  /**
   * Resolve a currency field's decimal places (rounding precision): default 2,
   * clamped to [2, 10]. Only consulted by 'currency' fields. The prop name is
   * `decimalPlaces`.
   */
  EntryDialog.prototype._decimalPlaces = function (field) {
    const n = field && field.decimalPlaces != null ? Number(field.decimalPlaces) : NaN;
    const base = Number.isFinite(n) && n > 0 ? n : 2;
    return Math.min(10, Math.max(2, base));
  };

  /**
   * Format a numeric value per type for display:
   *   integer  -> whole number (rounded, no decimals)
   *   decimal  -> preserves typed precision, min 1 / max 10 decimals
   *   currency -> thousands-grouped, NO symbol, rounded to field.decimalPlaces
   * Returns '' for empty/invalid values.
   */
  EntryDialog.prototype._formatNumber = function (value, type, field) {
    const num = value === '' || value == null ? NaN : Number(value);
    if (!Number.isFinite(num)) return '';
    if (type === 'integer') return Math.round(num).toLocaleString(undefined);
    if (type === 'currency') {
      const d = this._decimalPlaces(field);
      return num.toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d });
    }
    // decimal (default)
    return num.toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 10 });
  };

  /**
   * Parse a raw string value per type (strips formatting). Empty/NaN -> ''.
   */
  EntryDialog.prototype._parseNumber = function (raw, type, field) {
    if (raw === '' || raw == null) return '';
    const num = Number(String(raw).replace(/[^0-9.\-]/g, ''));
    if (isNaN(num)) return '';
    if (type === 'integer') return Math.round(num);
    if (type === 'currency') {
      const d = this._decimalPlaces(field);
      return Number(num.toFixed(d));
    }
    return num; // decimal
  };

  /**
   * The calendar icon rendered inside editable date/datetime fields
   * (overlay; native WebKit indicator hidden via CSS).
   */
  EntryDialog.prototype._dateIconSvg = function () {
    return `
      <svg class="nsd-date-icon" xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16">
        <rect x="1" y="1" width="14" height="14" rx="1" fill="#FFFFFF" stroke="#234A73" stroke-width="1.5"/>
        <rect x="1.75" y="1.75" width="12.5" height="3" fill="#4B91C5"/>
        <line x1="1.25" y1="5" x2="14.75" y2="5" stroke="#234A73" stroke-width="0.8"/>
        <line x1="4.5" y1="5" x2="4.5" y2="14.75" stroke="#4B91C5" stroke-width="0.5"/>
        <line x1="8" y1="5" x2="8" y2="14.75" stroke="#4B91C5" stroke-width="0.5"/>
        <line x1="11.5" y1="5" x2="11.5" y2="14.75" stroke="#4B91C5" stroke-width="0.5"/>
        <line x1="1.25" y1="8.25" x2="14.75" y2="8.25" stroke="#4B91C5" stroke-width="0.5"/>
        <line x1="1.25" y1="11.5" x2="14.75" y2="11.5" stroke="#4B91C5" stroke-width="0.5"/>
      </svg>
    `;
  };

  /**
   * Parse a time input to minutes since midnight (0-1439) or null. Accepts a
   * number/string of decimal HOURS (12.5 -> 750; 0.5 -> 30) or a time string
   * (12:30, 0:30, 1:05 pm / 1:05pm / 1:05 PM; am/pm optional, case-insensitive,
   * optional space). 12h strings map via am/pm (12am -> 0, 12pm -> 720).
   */
  EntryDialog.prototype._timeToMinutes = function (value) {
    if (value === '' || value == null) return null;
    if (typeof value === 'number') {
      if (!Number.isFinite(value) || value < 0) return null;
      const mins = Math.round(value * 60) % 1440;
      return (mins + 1440) % 1440;
    }
    const s = String(value).trim();
    if (!s) return null;
    if (/^\d+([.]\d+)?$/.test(s)) {
      const n = Number(s);
      if (!Number.isFinite(n)) return null;
      const mins = Math.round(n * 60) % 1440;
      return (mins + 1440) % 1440;
    }
    const m = s.match(/^(\d{1,2}):(\d{2})\s*(am|pm)?$/i);
    if (!m) return null;
    let h = parseInt(m[1], 10);
    const mm = parseInt(m[2], 10);
    const period = m[3] ? m[3].toLowerCase() : null;
    if (mm > 59) return null;
    if (period) {
      if (h < 1 || h > 12) return null;
      if (period === 'pm' && h !== 12) h += 12;
      if (period === 'am' && h === 12) h = 0;
    } else {
      if (h > 23) return null;
    }
    return h * 60 + mm;
  };

  /**
   * Normalize a time value to its canonical 24-hour zero-padded HH:MM string
   * ('' for empty/invalid). Independent of the field's format option.
   */
  EntryDialog.prototype._parseTime = function (value, field) {
    if (value === '' || value == null) return '';
    const mins = this._timeToMinutes(value);
    if (mins == null) return '';
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return `${h < 10 ? '0' : ''}${h}:${m < 10 ? '0' : ''}${m}`;
  };

  /**
   * Format a time value for display from the field's `format` token string
   * (e.g. 'hh:mm' 24h or 'hh:mm a' 12h). Falls back to hh:mm a (12h) when no
   * format is declared. '' for invalid.
   */
  EntryDialog.prototype._formatTime = function (value, field) {
    const mins = this._timeToMinutes(value);
    if (mins == null) return '';
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    const format = field && field.format;
    if (format && typeof format === 'string') {
      return this._renderDateTime(new Date(2000, 0, 1, h, m, 0, 0), format);
    }
    return this._renderDateTime(new Date(2000, 0, 1, h, m, 0, 0), 'hh:mm a');
  };

  /**
   * Resolve the field descriptor a time input belongs to: top-level by
   * data-field-name, otherwise the table column by data-col-key. Returns an
   * object (possibly empty) so _formatTime always has a format carrier.
   */
  EntryDialog.prototype._timeFieldFromInput = function ($inp) {
    const name = $inp.data('field-name');
    if (name) return this._getLayoutField(String(name)) || {};
    const key = $inp.data('col-key');
    const $row = $inp.closest('.nsd-table-row');
    if (key == null || !$row.length) return {};
    const cfg = this._getTableConfig($row);
    if (!cfg || !cfg.columns) return {};
    const cols = cfg.columns;
    for (let i = 0; i < cols.length; i++) {
      if (this._colKey(cols[i]) === key) return cols[i] || {};
    }
    return {};
  };

  /**
   * Render a Date into a display string from a case-sensitive token format:
   * date tokens YYYY / YY / MM / DD / MMM (uppercase) and time tokens hh / mm /
   * a (lowercase). A standalone `a` switches hh to a 12-hour clock and appends
   * lowercase am/pm; without it hh renders 24-hour. Tokens match as whole words
   * (longest token first); every other character passes through literally.
   * Returns '' for a non-string format or an invalid Date.
   */
  EntryDialog.prototype._renderDateTime = function (date, format) {
    if (!(format && typeof format === 'string')) return '';
    const d = new Date(date);
    if (isNaN(d.getTime())) return '';
    const hours = d.getHours();
    const is12 = /(^|[^a-z])a([^a-z]|$)/.test(format);
    return format.replace(/YYYY|YY|MMM|MM|DD|hh|mm|a/g, function (tok) {
      switch (tok) {
        case 'YYYY':
          return String(d.getFullYear());
        case 'YY':
          return String(d.getFullYear() % 100).padStart(2, '0');
        case 'MM':
          return String(d.getMonth() + 1);
        case 'DD':
          return String(d.getDate());
        case 'MMM':
          return d.toLocaleDateString(undefined, { month: 'short' });
        case 'hh':
          return is12 ? String(hours % 12 || 12) : String(hours).padStart(2, '0');
        case 'mm':
          return String(d.getMinutes()).padStart(2, '0');
        case 'a':
          return is12 ? (hours < 12 ? 'am' : 'pm') : 'am';
        default:
          return tok;
      }
    });
  };

  EntryDialog.prototype.formatDate = function (date, format, opts) {
    // A declared `format` token string wins; otherwise the default is
    // MM/DD/YYYY (date) or MM/DD/YYYY hh:mm a (datetime) when showTime is set.
    if (format && typeof format === 'string') {
      return this._renderDateTime(date, format);
    }
    return this._renderDateTime(date, opts && opts.showTime ? 'MM/DD/YYYY hh:mm a' : 'MM/DD/YYYY');
  };

  /**
   * Wall-clock ISO 'YYYY-MM-DDTHH:MM:SS' (no timezone suffix) for a date, in
   * whatever zone the runtime local fields carry. Task dates are plain wall-clock,
   * so this is the representation payloads should use to round-trip cleanly.
   */
  EntryDialog.prototype._toDatetimeLocal = function (date) {
    const d = new Date(date);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    const h = String(d.getHours()).padStart(2, '0');
    let min = String(d.getMinutes()).padStart(2, '0');
    return `${y}-${m}-${day}T${h}:${min}`;
  };

  EntryDialog.prototype._showWarnTooltip = function (e, msg, cls, textColor) {
    if (!this.$warnTooltip || !msg) return;
    this.$warnTooltip.removeClass('is-warn is-warn-yellow');
    const safeColor = sanitizeColor(cls || '');
    if (safeColor) {
      this.$warnTooltip.css('background-color', safeColor).css('border-color', safeColor);
    } else {
      this.$warnTooltip.css('background-color', '').css('border-color', '');
      this.$warnTooltip.addClass(cls || 'is-warn');
    }
    const safeText = sanitizeColor(textColor || '');
    this.$warnTooltip.css('color', safeText || '');
    this.$warnTooltip.html(`<div style="max-width:280px;white-space:pre-line;">${escapeHtml(msg)}</div>`);
    this.$warnTooltip.css({ display: 'block', left: 0, top: 0 });
    let tpW = this.$warnTooltip.outerWidth();
    let tpH = this.$warnTooltip.outerHeight();
    let left = e.clientX + 14;
    let top = e.clientY - 10;
    if (left + tpW > window.innerWidth) left = Math.max(10, window.innerWidth - tpW - 10);
    if (top + tpH > window.innerHeight) top = Math.max(10, window.innerHeight - tpH - 10);
    if (left < 0) left = 10;
    if (top < 0) top = 10;
    this.$warnTooltip.css({ left: `${left}px`, top: `${top}px` });
  };

  EntryDialog.prototype._hideWarnTooltip = function () {
    if (this.$warnTooltip) this.$warnTooltip.hide();
  };

  // ------------------------------------------------------------------ create

  /**
   * Open the standalone editor modal, editing the supplied data object.
   * The editor is a verbatim copy of the original Task Editor; only the modal wiring here
   * is nsentrydialog-specific.
   *
   * @param {Object} formLayout  Field layout (title/buttons/columns/view/fields) - declared by the caller.
   *                             title sets the editor title bar (omitted = blank).
   *                             buttons is an array of { label, result?, primary?, color?, textColor? }
   *                             descriptors; it is the ONLY source of action buttons (none are
   *                             built in - omit it and the actions bar stays empty). A button
   *                             with a defined `result` commits (validate + merge) and emits
   *                             success(result, merged). A button with no `result` just closes
   *                             without committing, emitting success(null, {}).
   * @param {Object} data        Plain data object to seed/edit; Save merges edits into a copy.
   * @param {Object} [callbacks] { success(result, valueObj), failure(reason)? }
   *                             valueObj = the FULL merged data object on a commit,
   *                             or unchanged base data on a discard (result null/2),
   *                             or an empty object {} on a no-result button close.
   */
  function create(formLayout, data, callbacks) {
    const cb = callbacks || {};
    const layout = formLayout || {};
    const $ = (typeof window !== 'undefined' && (window.jQuery || window.$)) || null;
    if (!$) throw new Error(`${MODULE_NAME}: jQuery is required`);

    const baseData = deepClone(data == null ? {} : data);
    let done = false;
    const emit = function (result, valueObj) {
      if (done) return;
      done = true;
      if (typeof cb.success === 'function') {
        try {
          cb.success(result, valueObj);
        } catch (e) {
          /* consumer */
        }
      }
    };

    const host = new EntryDialog({}, $);
    host._emitResult = emit;
    host._title = layout.title;
    host._buttons =
      Array.isArray(layout.buttons) && layout.buttons.length ? layout.buttons : null;

    // Discard / commit paths all funnel through closeEditor; wrap it so a
    // pending result (a committed merge, or an unwritten discard) reports its
    // stored code + value, a bare close reports an empty discard
    // success(null, {}), and every close tears the modal down once.
    const protoClose = EntryDialog.prototype.closeEditor;
    host.closeEditor = function () {
      const pending = this._pendingResult;
      if (pending) {
        this._pendingResult = null;
        this._emitResult(pending[0], pending[1]);
      } else {
        this._emitResult(null, {});
      }
      protoClose.call(this);
      this._teardown();
    };

    try {
      injectCss();
      host.buildEditor();
      // create() always supplies a plain object, so openEditor takes the
      // draft/object branch (no chart id lookup).
      host.openEditor(formLayout || {}, baseData);
      return host;
    } catch (e) {
      host._teardown();
      if (typeof cb.failure === 'function') cb.failure(e);
      else throw e;
    }
  }

  return {
    create: create,
  };
});
