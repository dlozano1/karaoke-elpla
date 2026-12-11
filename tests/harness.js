/**
 * harness.js — Carrega la lògica real del backend (.gs) en un context VM
 * amb l'entorn Apps Script simulat (mock-appsscript.js).
 *
 * Ús:
 *   const { loadBackend } = require('./harness');
 *   const api = loadBackend();          // entorn nou + API del backend
 *   api.env._props.setProperty(...);    // accés directe al mock
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { createEnvironment } = require('./mock-appsscript');

const SRC_DIR = path.join(__dirname, '..', 'src');

// Ordre de càrrega: dependències primer. Code.gs s'omet (necessita HtmlService
// complet per renderitzar; el ruteig es prova amb el stub separat).
const GS_FILES = [
  'Utils.gs',
  'Config.gs',
  'Setup.gs',
  'Songs.gs',
  'Sessions.gs',
  'Queue.gs',
  'Security.gs',
  'AdminBackend.gs'
];

/**
 * Carrega el backend en un entorn nou.
 * @param {object} [options]
 * @param {boolean} [options.withCatalog] — crea un catàleg de mostra a "Full 1".
 * @param {boolean} [options.initDb] — executa _initDatabase() (pestanyes + config).
 * @param {string} [options.adminPassword] — estableix ADMIN_PASSWORD.
 */
function loadBackend(options) {
  options = options || {};
  const env = createEnvironment();

  const sandbox = Object.assign(Object.create(null), env);
  sandbox.console = console;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);

  for (const file of GS_FILES) {
    const code = fs.readFileSync(path.join(SRC_DIR, file), 'utf8');
    vm.runInContext(code, sandbox, { filename: file });
  }

  const api = {
    env,
    sandbox,
    // Referències directes a funcions del backend:
    call(name, ...args) {
      const fn = sandbox[name];
      if (typeof fn !== 'function') throw new Error('Funció no trobada al backend: ' + name);
      return fn.apply(sandbox, args);
    }
  };

  if (options.adminPassword) {
    env._props.setProperty('ADMIN_PASSWORD', options.adminPassword);
  }

  if (options.withCatalog) {
    seedCatalog(api);
  }

  if (options.initDb) {
    api.call('_initDatabase');
  }

  return api;
}

/**
 * Escriu un catàleg de mostra a la pestanya "Full 1" del spreadsheet actiu
 * (simula el "Llistat Ultrastar" real, sense capçaleres).
 */
function seedCatalog(api, songs) {
  songs = songs || DEFAULT_TEST_CATALOG;
  const ss = api.env.SpreadsheetApp.getActiveSpreadsheet() ||
    api.env.SpreadsheetApp.create('Karaoke El Pla — TEST');
  const cat = ss.getSheetByName('Full 1') || ss.insertSheet('Full 1');
  cat.clear();
  cat.getRange(1, 1, songs.length, 2).setValues(songs);
  return ss;
}

/** Catàleg de mostra (6 cançons + files buides/incompletes per provar el filtrat). */
const DEFAULT_TEST_CATALOG = [
  ['OH!3 feat. Katy Perry', 'Starstrukk'],
  ['A Flock of Seagulls', 'I Ran (So Far Away)'],
  ['ABBA', 'Chiquitita'],
  ['ABBA', 'Dancing Queen'],
  ['ABBA', 'Mamma Mia'],
  ['Wham!', 'Last Christmas'],
  ['', ''],                       // fila buida → s'ha d'ignorar
  ['Solament artista', ''],       // fila incompleta → s'ha d'ignorar
  ['Alejandro Sanz', 'Corazón partío'], // amb accents → proves de cerca
  ['ABBA', 'Dancing Queen']       // duplicat exacte → s'ha d'ignorar
];

/**
 * Construeix un spreadsheet "real" de test (catàleg + pestanyes) i el
 * enllaça com a actiu. Equivalent a _initTestDatabase() però en memòria.
 */
function createTestDatabase(options) {
  const api = loadBackend(Object.assign({ withCatalog: true }, options));
  const ss = api.env.SpreadsheetApp.getActiveSpreadsheet();
  api.call('_initDatabase');
  return { api, ss };
}

module.exports = {
  loadBackend,
  seedCatalog,
  createTestDatabase,
  DEFAULT_TEST_CATALOG,
  SRC_DIR,
  GS_FILES
};