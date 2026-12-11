/**
 * mock-appsscript.js — Simulació en memòria de l'entorn d'Apps Script V8
 * per executar la lògica real del backend (.gs) en Node sense tocar cap
 * Google Sheet real.
 *
 * Serveis simulats: SpreadsheetApp, PropertiesService, CacheService,
 * LockService, Utilities, ScriptApp, HtmlService (mínim, per rutes doGet).
 */
'use strict';

const crypto = require('crypto');

/* ------------------------------------------------------------------ */
/* Utilities                                                           */
/* ------------------------------------------------------------------ */

const Utilities = {
  DigestAlgorithm: { SHA_256: 'SHA_256', SHA_1: 'SHA_1', MD5: 'MD5' },
  Charset: { UTF_8: 'UTF_8' },

  getUuid() {
    return crypto.randomUUID();
  },

  /** Retorna un array de bytes (com Apps Script). */
  computeDigest(algorithm, input, charset) {
    const algo = String(algorithm || 'SHA_256').replace('_', '-').toLowerCase();
    const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), 'utf8');
    return Array.from(crypto.createHash(algo).update(buf).digest());
  },

  /** No-op: els tests no han d'esperar reintentos reals. */
  sleep(_ms) {},

  formatString(template, ...args) {
    return String(template).replace(/\$\$/g, (m, ...rest) => {
      // Apps Script usa $0..$9; simplifiquem a $1..$9 posicional.
      return args[Number(rest[rest.length - 1]) - 1] !== undefined
        ? String(args[Number(rest[rest.length - 1]) - 1]) : m;
    });
  }
};

/* ------------------------------------------------------------------ */
/* Range                                                               */
/* ------------------------------------------------------------------ */

class MockRange {
  constructor(sheet, row, col, numRows, numCols) {
    this._sheet = sheet;
    this._row = row;
    this._col = col;
    this._numRows = numRows || 1;
    this._numCols = numCols || 1;
  }

  getRow() { return this._row; }
  getColumn() { return this._col; }
  getNumRows() { return this._numRows; }
  getNumColumns() { return this._numCols; }

  getValues() {
    const out = [];
    for (let r = 0; r < this._numRows; r++) {
      const line = [];
      const rowData = this._sheet.data[this._row - 1 + r] || [];
      for (let c = 0; c < this._numCols; c++) {
        line.push(rowData[this._col - 1 + c] !== undefined ? rowData[this._col - 1 + c] : '');
      }
      out.push(line);
    }
    return out;
  }

  setValues(values) {
    if (!Array.isArray(values)) throw new Error('setValues: cal un array 2D');
    for (let r = 0; r < values.length; r++) {
      const targetRow = this._row - 1 + r;
      while (this._sheet.data.length <= targetRow) this._sheet.data.push([]);
      const rowData = this._sheet.data[targetRow];
      for (let c = 0; c < values[r].length; c++) {
        rowData[this._col - 1 + c] = values[r][c];
      }
    }
    return this;
  }

  getValue() {
    const rowData = this._sheet.data[this._row - 1] || [];
    return rowData[this._col - 1] !== undefined ? rowData[this._col - 1] : '';
  }

  setValue(v) {
    const targetRow = this._row - 1;
    while (this._sheet.data.length <= targetRow) this._sheet.data.push([]);
    this._sheet.data[targetRow][this._col - 1] = v;
    return this;
  }

  clearContent() { return this.clear(); }

  clear() {
    for (let r = 0; r < this._numRows; r++) {
      const rowData = this._sheet.data[this._row - 1 + r];
      if (!rowData) continue;
      for (let c = 0; c < this._numCols; c++) rowData[this._col - 1 + c] = '';
    }
    return this;
  }

  // Format: no-op encadenable.
  setFontWeight() { return this; }
  setBackground() { return this; }
  setFontColor() { return this; }
  setFontSize() { return this; }
}

/* ------------------------------------------------------------------ */
/* Sheet                                                               */
/* ------------------------------------------------------------------ */

class MockSheet {
  constructor(name) {
    this.name = name;
    this.data = []; // array de files (cada fila = array de valors)
    this._frozenRows = 0;
  }

  getName() { return this.name; }

  getDataRange() {
    const numRows = Math.max(1, this.data.length);
    let numCols = 1;
    for (const row of this.data) numCols = Math.max(numCols, row.length);
    return new MockRange(this, 1, 1, numRows, numCols);
  }

  getRange(a, b, c, d) {
    if (typeof a === 'string') {
      // Notació A1 simplificada (noms de columnes d'una lletra).
      const m = /^([A-Z]+)(\d+)$/.exec(a);
      if (!m) throw new Error('getRange: notació A1 no suportada al mock: ' + a);
      let col = 0;
      for (const ch of m[1]) col = col * 26 + (ch.charCodeAt(0) - 64);
      return new MockRange(this, Number(m[2]), col, 1, 1);
    }
    return new MockRange(this, a, b, c, d);
  }

  getLastRow() { return this.data.length; }
  getLastColumn() {
    let n = 0;
    for (const row of this.data) n = Math.max(n, row.length);
    return n;
  }

  appendRow(values) {
    this.data.push(values.slice());
    return this;
  }

  deleteRow(rowPos) {
    if (rowPos >= 1 && rowPos <= this.data.length) this.data.splice(rowPos - 1, 1);
    return this;
  }

  clear() {
    this.data = [];
    return this;
  }

  clearContents() { return this.clear(); }

  setFrozenRows(n) { this._frozenRows = n; return this; }
  getFrozenRows() { return this._frozenRows; }
}

/* ------------------------------------------------------------------ */
/* Spreadsheet                                                         */
/* ------------------------------------------------------------------ */

class MockSpreadsheet {
  constructor(name, id) {
    this._name = name;
    this._id = id;
    this._sheets = [];
    this._url = 'https://docs.google.com/spreadsheets/d/' + id + '/edit';
  }

  getName() { return this._name; }
  getId() { return this._id; }
  getUrl() { return this._url; }

  getSheets() { return this._sheets.slice(); }

  getSheetByName(name) {
    for (const s of this._sheets) if (s.name === name) return s;
    return null;
  }

  insertSheet(name) {
    if (this.getSheetByName(name)) throw new Error('Ja existeix la fulla: ' + name);
    const s = new MockSheet(name);
    this._sheets.push(s);
    return s;
  }

  getActiveSheet() { return this._sheets[0] || null; }
}

/* ------------------------------------------------------------------ */
/* SpreadsheetApp                                                      */
/* ------------------------------------------------------------------ */

class MockSpreadsheetApp {
  constructor() {
    this._registry = new Map(); // id -> MockSpreadsheet
    this._active = null;
    this._counter = 0;
  }

  create(name) {
    const id = 'mock_ss_' + (++this._counter) + '_' + crypto.randomBytes(4).toString('hex');
    const ss = new MockSpreadsheet(name, id);
    // Un spreadsheet nou ve amb una fulla per defecte ("Full 1" en català).
    ss.insertSheet('Full 1');
    this._registry.set(id, ss);
    this._active = ss;
    return ss;
  }

  openById(id) {
    const ss = this._registry.get(id);
    if (!ss) throw new Error('Spreadsheet no trobat amb ID: ' + id);
    return ss;
  }

  getActiveSpreadsheet() { return this._active; }

  /** Helper de test: registra un spreadsheet extern (per simular el document real). */
  _register(ss) {
    this._registry.set(ss.getId(), ss);
    return ss;
  }
}

/* ------------------------------------------------------------------ */
/* PropertiesService                                                   */
/* ------------------------------------------------------------------ */

class MockProperties {
  constructor() { this._store = {}; }
  getProperty(key) { return Object.prototype.hasOwnProperty.call(this._store, key) ? this._store[key] : null; }
  setProperty(key, value) { this._store[key] = String(value); return this; }
  deleteProperty(key) { delete this._store[key]; return this; }
  getProperties() { return Object.assign({}, this._store); }
  setProperties(obj) { for (const k in obj) this._store[k] = String(obj[k]); return this; }
}

class MockPropertiesService {
  constructor() { this._script = new MockProperties(); }
  getScriptProperties() { return this._script; }
  getDocumentProperties() { return new MockProperties(); }
  getUserProperties() { return new MockProperties(); }
}

/* ------------------------------------------------------------------ */
/* CacheService                                                        */
/* ------------------------------------------------------------------ */

class MockCache {
  constructor() { this._store = new Map(); } // key -> { value, expiresAt }

  _alive(key) {
    const entry = this._store.get(key);
    if (!entry) return null;
    if (entry.expiresAt && Date.now() > entry.expiresAt) {
      this._store.delete(key);
      return null;
    }
    return entry.value;
  }

  get(key) { return this._alive(key); }

  getAll(keys) {
    const out = {};
    for (const k of keys) {
      const v = this._alive(k);
      if (v !== null) out[k] = v;
    }
    return out;
  }

  put(key, value, ttlSeconds) {
    this._store.set(key, { value: String(value), expiresAt: ttlSeconds ? Date.now() + ttlSeconds * 1000 : 0 });
  }

  putAll(map, ttlSeconds) {
    for (const k in map) this.put(k, map[k], ttlSeconds);
  }

  remove(key) { this._store.delete(key); }

  /** Helper de test: força l'expiració immediata d'una clau. */
  _expire(key) {
    const entry = this._store.get(key);
    if (entry) entry.expiresAt = Date.now() - 1;
  }
}

class MockCacheService {
  constructor() { this._script = new MockCache(); }
  getScriptCache() { return this._script; }
  getDocumentCache() { return new MockCache(); }
  getUserCache() { return new MockCache(); }
}

/* ------------------------------------------------------------------ */
/* LockService                                                         */
/* ------------------------------------------------------------------ */

/**
 * Mock de LockService.
 *
 * IMPORTANT: el lock d'Apps Script NO és reentrant. Si una funció que ja
 * té el lock en crida una altra que en demana un de nou (mateix lock),
 * es produeix un deadlock. Per detectar-ho, el llançem com a error clar.
 */
class MockLock {
  constructor() {
    this._held = false;
    this._owner = null; // stack de "què" té el lock (per diagnòstic)
  }
  waitLock(_timeoutMs) {
    if (this._held) {
      throw new Error(
        'Lock no disponible (mock): deadlock per lock no reentrant. ' +
        'Cadena: ' + (this._owner ? this._owner.join(' -> ') : '?')
      );
    }
    this._held = true;
    this._owner = [];
  }
  tryLock() {
    if (this._held) return false;
    this._held = true;
    this._owner = [];
    return true;
  }
  releaseLock() {
    this._held = false;
    this._owner = null;
  }
  hasLock() { return this._held; }
  /** Helper de diagnòstic: afegeix una etiqueta a la cadena d'owner. */
  _pushOwner(label) { if (this._owner) this._owner.push(label); }
  _popOwner() { if (this._owner) this._owner.pop(); }
}

class MockLockService {
  constructor() { this._script = new MockLock(); }
  getScriptLock() { return this._script; }
  getDocumentLock() { return new MockLock(); }
}

/* ------------------------------------------------------------------ */
/* ScriptApp / HtmlService (mínims)                                    */
/* ------------------------------------------------------------------ */

const ScriptApp = {
  getScriptId() { return 'mock_script_id_123'; },
  getProjectKey() { return 'mock_project_key'; }
};

/** Stub d'HtmlService per provar el ruteig de doGet sense renderitzar. */
function createHtmlServiceStub() {
  const calls = { templates: [] };
  function makeOutput(name) {
    const output = {
      _name: name,
      setTitle(t) { output._title = t; return output; },
      addMetaTag(k, v) { return output; },
      setXFrameOptionsMode(m) { return output; },
      getContent() { return '<html><!-- ' + name + ' --></html>'; }
    };
    return output;
  }
  return {
    _calls: calls,
    XFrameOptionsMode: { SAMEORIGIN: 'SAMEORIGIN', ALLOWALL: 'ALLOWALL' },
    createTemplateFromFile(name) {
      calls.templates.push(name);
      return {
        _name: name,
        evaluate() { return makeOutput(name); }
      };
    },
    createHtmlOutputFromFile(name) {
      calls.templates.push(name);
      return makeOutput(name);
    },
    createOutput(html) { return makeOutput('inline'); }
  };
}

/* ------------------------------------------------------------------ */
/* Factoria: construeix un entorn complet i fresc                      */
/* ------------------------------------------------------------------ */

function createEnvironment() {
  const spreadsheetApp = new MockSpreadsheetApp();
  const propertiesService = new MockPropertiesService();
  const cacheService = new MockCacheService();
  const lockService = new MockLockService();
  const htmlService = createHtmlServiceStub();

  return {
    SpreadsheetApp: spreadsheetApp,
    PropertiesService: propertiesService,
    CacheService: cacheService,
    LockService: lockService,
    Utilities,
    ScriptApp,
    HtmlService: htmlService,
    // Accesos directes per als tests:
    _spreadsheetApp: spreadsheetApp,
    _cache: cacheService.getScriptCache(),
    _props: propertiesService.getScriptProperties(),
    _lock: lockService.getScriptLock(),
    _html: htmlService
  };
}

module.exports = {
  createEnvironment,
  MockSpreadsheet,
  MockSheet,
  MockRange,
  MockCache,
  MockLock
};