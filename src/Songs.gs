/**
 * Songs.gs — Catàleg de cançons des de la pestanya "Full 1" (sense capçaleres).
 * Càrrega dinàmica, ID estable per hash, memòria cau fragmentada amb CacheService.
 */

var CACHE_CATALOG_PREFIX = 'cat_';
var CACHE_CATALOG_META = 'cat_meta';
var CACHE_CATALOG_CHUNK_SIZE = 60; // cançons per fragment (llindar de seguretat < 100KB)

/**
 * Llegeix el catàleg complet del Google Sheets. Ignora files buides o incompletes.
 * No modifica mai les dades originals.
 */
function _readCatalogFromSheet() {
  var ss = _getSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_CATALOG);
  if (!sheet) throw new Error('No existeix la pestanya del catàleg "' + SHEET_CATALOG + '".');
  var lastRow = sheet.getLastRow();
  if (lastRow < 1) return [];
  var values = sheet.getRange(1, 1, lastRow, 2).getValues();
  var songs = [];
  var seen = {};
  for (var i = 0; i < values.length; i++) {
    var artist = String(values[i][0] == null ? '' : values[i][0]).trim();
    var title = String(values[i][1] == null ? '' : values[i][1]).trim();
    if (!artist || !title) continue; // fila buida o incompleta
    var id = _songId(artist, title);
    if (seen[id]) continue; // duplicat exacte
    seen[id] = true;
    songs.push({ id: id, artist: artist, title: title });
  }
  return songs;
}

/** Desa el catàleg a CacheService, fragmentat si cal. */
function _cacheCatalog(songs) {
  var cache = CacheService.getScriptCache();
  // Elimina fragments antics.
  var metaRaw = cache.get(CACHE_CATALOG_META);
  if (metaRaw) {
    try {
      var old = JSON.parse(metaRaw);
      for (var i = 0; i < (old.chunks || 0); i++) cache.remove(CACHE_CATALOG_PREFIX + i);
    } catch (e) { /* ignore */ }
  }
  var chunks = Math.ceil(songs.length / CACHE_CATALOG_CHUNK_SIZE) || 1;
  var writes = {};
  for (var c = 0; c < chunks; c++) {
    var slice = songs.slice(c * CACHE_CATALOG_CHUNK_SIZE, (c + 1) * CACHE_CATALOG_CHUNK_SIZE);
    writes[CACHE_CATALOG_PREFIX + c] = JSON.stringify(slice);
  }
  writes[CACHE_CATALOG_META] = JSON.stringify({ chunks: chunks, total: songs.length, ts: Date.now() });
  cache.putAll(writes, 21600); // 6 hores
}

/** Invalida la memòria cau del catàleg. */
function _invalidateCatalogCache() {
  var cache = CacheService.getScriptCache();
  var metaRaw = cache.get(CACHE_CATALOG_META);
  if (metaRaw) {
    try {
      var old = JSON.parse(metaRaw);
      for (var i = 0; i < (old.chunks || 0); i++) cache.remove(CACHE_CATALOG_PREFIX + i);
    } catch (e) { /* ignore */ }
  }
  cache.remove(CACHE_CATALOG_META);
}

/**
 * Retorna el catàleg complet (amb memòria cau).
 * Format: { ok: true, songs: [...], total: n, updatedAt: ts }
 */
function getCatalog() {
  try {
    var cache = CacheService.getScriptCache();
    var metaRaw = cache.get(CACHE_CATALOG_META);
    if (metaRaw) {
      var meta = JSON.parse(metaRaw);
      var reads = [];
      for (var i = 0; i < meta.chunks; i++) reads.push(CACHE_CATALOG_PREFIX + i);
      var cached = cache.getAll(reads);
      var songs = [];
      var complete = true;
      for (var j = 0; j < meta.chunks; j++) {
        var part = cached[CACHE_CATALOG_PREFIX + j];
        if (!part) { complete = false; break; }
        songs = songs.concat(JSON.parse(part));
      }
      if (complete && songs.length === meta.total) {
        return _ok({ songs: songs, total: songs.length, updatedAt: meta.ts, cached: true });
      }
    }
    var fresh = _withRetry(function () { return _readCatalogFromSheet(); });
    _cacheCatalog(fresh);
    return _ok({ songs: fresh, total: fresh.length, updatedAt: Date.now(), cached: false });
  } catch (e) {
    return _error('No s\'ha pogut carregar el catàleg: ' + e.message, 'CATALOG_ERROR');
  }
}

/** Força la recàrrega del catàleg des del Sheets (admin). */
function _refreshCatalog() {
  _invalidateCatalogCache();
  var songs = _withRetry(function () { return _readCatalogFromSheet(); });
  _cacheCatalog(songs);
  return _ok({ total: songs.length, updatedAt: Date.now() });
}

/** Comprova si un ID de cançó existeix al catàleg (per validar inscripcions). */
function _songExists(songId) {
  var res = getCatalog();
  if (!res.ok) return false;
  for (var i = 0; i < res.songs.length; i++) {
    if (res.songs[i].id === songId) return true;
  }
  return false;
}
