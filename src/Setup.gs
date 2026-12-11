/**
 * Setup.gs — Inicialització de la base de dades (pestanyes i valors per defecte).
 * Aquestes funcions NO s'exposen al client (sufix _).
 */

/**
 * Crea les pestanyes necessàries només si no existeixen i escriu la configuració
 * per defecte. No modifica mai la pestanya del catàleg "Full 1".
 * Executar manualment des de l'editor d'Apps Script: _initDatabase()
 */
function _initDatabase() {
  var ss = _getSpreadsheet();
  var created = [];

  if (!ss.getSheetByName(SHEET_INSCRIPTIONS)) {
    var sh = ss.insertSheet(SHEET_INSCRIPTIONS);
    sh.getRange(1, 1, 1, 12).setValues([[
      'ID', 'SESSION_ID', 'DATA_INSCRIPCIO', 'PARTICIPANTS', 'SONG_ID',
      'ARTISTA', 'CANCO', 'ESTAT', 'ORDRE', 'HORA_INICI', 'HORA_FINAL', 'REQUEST_ID'
    ]]);
    sh.getRange(1, 1, 1, 12).setFontWeight('bold').setBackground('#4a1d96').setFontColor('#ffffff');
    sh.setFrozenRows(1);
    created.push(SHEET_INSCRIPTIONS);
  }

  if (!ss.getSheetByName(SHEET_CONFIG)) {
    var sc = ss.insertSheet(SHEET_CONFIG);
    sc.getRange(1, 1, 1, 2).setValues([['CLAU', 'VALOR']]);
    sc.getRange(1, 1, 1, 2).setFontWeight('bold').setBackground('#4a1d96').setFontColor('#ffffff');
    sc.setFrozenRows(1);
    for (var key in DEFAULT_CONFIG) {
      if (Object.prototype.hasOwnProperty.call(DEFAULT_CONFIG, key)) {
        sc.appendRow([key, DEFAULT_CONFIG[key]]);
      }
    }
    created.push(SHEET_CONFIG);
  }

  if (!ss.getSheetByName(SHEET_SESSIONS)) {
    var se = ss.insertSheet(SHEET_SESSIONS);
    se.getRange(1, 1, 1, 5).setValues([['ID', 'NOM', 'DATA_INICI', 'DATA_FINAL', 'ESTAT']]);
    se.getRange(1, 1, 1, 5).setFontWeight('bold').setBackground('#4a1d96').setFontColor('#ffffff');
    se.setFrozenRows(1);
    created.push(SHEET_SESSIONS);
  }

  // Assegura que la configuració per defecte existeix.
  var map = _getConfigMap();
  for (var k in DEFAULT_CONFIG) {
    if (Object.prototype.hasOwnProperty.call(DEFAULT_CONFIG, k) && !map[k]) {
      _setConfig(k, DEFAULT_CONFIG[k]);
    }
  }

  return 'Inicialització completada. Pestanyes creades: ' + (created.length ? created.join(', ') : 'cap (tot ja existia)');
}

/** Obté el spreadsheet lligat al projecte (o l'ID configurat a les propietats). */
function _getSpreadsheet() {
  var id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if (id) return SpreadsheetApp.openById(id);
  var active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) return active;
  throw new Error('Spreadsheet no trobat. Configura la propietat SPREADSHEET_ID amb l\'ID del document.');
}

/** Configura l'ID del spreadsheet de proves/producció (executar des de l'editor). */
function _setSpreadsheetId(id) {
  if (!id) throw new Error('Cal indicar l\'ID del spreadsheet.');
  PropertiesService.getScriptProperties().setProperty('SPREADSHEET_ID', String(id));
  return 'SPREADSHEET_ID configurat.';
}

/**
 * Inicialitza una BASE DE DADES DE PROVES (document separat) sense tocar el
 * document real. Crea un spreadsheet nou amb un catàleg de mostra petit.
 * Executar manualment: _initTestDatabase()
 */
function _initTestDatabase() {
  var ss = SpreadsheetApp.create('Karaoke El Pla — BASE DE PROVES');
  var cat = ss.getSheetByName(SHEET_CATALOG) || ss.insertSheet(SHEET_CATALOG);
  cat.getRange(1, 1, 6, 2).setValues([
    ['OH!3 feat. Katy Perry', 'Starstrukk'],
    ['A Flock of Seagulls', 'I Ran (So Far Away)'],
    ['ABBA', 'Chiquitita'],
    ['ABBA', 'Dancing Queen'],
    ['ABBA', 'Mamma Mia'],
    ['Wham!', 'Last Christmas']
  ]);
  PropertiesService.getScriptProperties().setProperty('SPREADSHEET_ID', ss.getId());
  _initDatabase();
  var msg = 'Base de proves creada: ' + ss.getUrl() + ' — ID: ' + ss.getId();
  Logger.log(msg);
  return msg;
}

/** Mostra la configuració actual (propietats del script) al registre. */
function _mostrarConfiguracio() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('SPREADSHEET_ID');
  var clau = props.getProperty('ADMIN_PASSWORD') ? 'CONFIGURADA' : 'NO CONFIGURADA';
  Logger.log('SPREADSHEET_ID: ' + (id || '(no definit)'));
  Logger.log('ADMIN_PASSWORD: ' + clau);
  if (id) {
    try {
      var ss = SpreadsheetApp.openById(id);
      Logger.log('Spreadsheet accessible: ' + ss.getName());
      Logger.log('Pestanyes: ' + ss.getSheets().map(function (s) { return s.getName(); }).join(', '));
    } catch (e) {
      Logger.log('ERROR obrint el spreadsheet: ' + e);
    }
  }
  return 'Configuració registrada al log (Execution log).';
}
