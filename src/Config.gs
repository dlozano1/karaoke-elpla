/**
 * Config.gs — Accés a la pestanya "Configuracio" i a les propietats de l'script.
 */

var SHEET_CATALOG = 'Full 1';
var SHEET_INSCRIPTIONS = 'Inscripcions';
var SHEET_CONFIG = 'Configuracio';
var SHEET_SESSIONS = 'Sessions';

var DEFAULT_CONFIG = {
  NOM_KARAOKE: 'KARAOKE · EL PLA',
  NOM_CENTRE: "Institut Pla de l'Estany",
  SESSIO_ACTIVA_ID: '',
  INSCRIPCIONS_OBERTES: 'SI',
  INTERVAL_ACTUALITZACIO: '10',
  URL_PUBLICA: ''
};

/** Retorna totes les configuracions com a objecte {CLAU: VALOR}. */
function _getConfigMap() {
  var ss = _getSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_CONFIG);
  if (!sheet) return Object.assign({}, DEFAULT_CONFIG);
  var values = sheet.getDataRange().getValues();
  var map = Object.assign({}, DEFAULT_CONFIG);
  for (var i = 1; i < values.length; i++) {
    var key = String(values[i][0] || '').trim();
    if (key) map[key] = String(values[i][1] == null ? '' : values[i][1]);
  }
  return map;
}

/** Llegeix una clau concreta de configuració. */
function _getConfig(key) {
  var map = _getConfigMap();
  return map[key] !== undefined && map[key] !== '' ? map[key] : (DEFAULT_CONFIG[key] || '');
}

/** Escriu (o crea) una clau de configuració en bloc. */
function _setConfig(key, value) {
  var ss = _getSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_CONFIG);
  if (!sheet) throw new Error('No existeix la pestanya ' + SHEET_CONFIG);
  var values = sheet.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][0]).trim() === key) {
      sheet.getRange(i + 1, 2).setValue(value);
      return;
    }
  }
  sheet.appendRow([key, value]);
}

/** Contrasenya d'administració: NOMÉS a les propietats de l'script (mai al codi). */
function _getAdminPassword() {
  return PropertiesService.getScriptProperties().getProperty('ADMIN_PASSWORD') || '';
}

/** Estableix la contrasenya d'administració (executar des de l'editor, no des del client). */
function _setAdminPassword(password) {
  if (!password || String(password).length < 4) {
    throw new Error('La contrasenya ha de tenir almenys 4 caràcters.');
  }
  PropertiesService.getScriptProperties().setProperty('ADMIN_PASSWORD', String(password));
  return 'Contrasenya d\'administració configurada correctament.';
}

/** URL pública de l'aplicació web (s'omple en desplegar). */
function _getPublicUrl() {
  var url = _getConfig('URL_PUBLICA');
  if (url) return url;
  try {
    return ScriptApp.getScriptId() ? '' : '';
  } catch (e) {
    return '';
  }
}
