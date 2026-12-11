/**
 * Queue.gs — Nucli de la cua: inscripcions, cançó actual, reordenació.
 * Totes les mutacions usen LockService i operacions en bloc.
 */

var CACHE_PUBLIC_STATE = 'pub_state_v1';
var CACHE_PUBLIC_TTL = 4; // segons

/** Llegeix totes les files d'inscripcions d'una sessió (en memòria). */
function _readSessionInscriptions(sessionId) {
  var ss = _getSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_INSCRIPTIONS);
  if (!sheet) throw new Error('No existeix la pestanya Inscripcions.');
  var values = sheet.getDataRange().getValues();
  var rows = [];
  for (var i = 1; i < values.length; i++) {
    if (!values[i][0]) continue;
    if (sessionId && String(values[i][1]) !== sessionId) continue;
    rows.push({
      rowNum: i + 1,
      id: String(values[i][0]),
      sessionId: String(values[i][1]),
      dataInscripcio: values[i][2] ? new Date(values[i][2]).toISOString() : '',
      participants: String(values[i][3] || ''),
      songId: String(values[i][4] || ''),
      artist: String(values[i][5] || ''),
      title: String(values[i][6] || ''),
      status: String(values[i][7] || ''),
      order: Number(values[i][8]) || 0,
      horaInici: values[i][9] ? new Date(values[i][9]).toISOString() : '',
      horaFinal: values[i][10] ? new Date(values[i][10]).toISOString() : '',
      requestId: String(values[i][11] || '')
    });
  }
  return rows;
}

/** Escriptura en bloc: sobreescriu totes les files d'inscripcions de la sessió. */
function _writeSessionInscriptions(sessionId, rows) {
  var ss = _getSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_INSCRIPTIONS);
  if (!sheet) throw new Error('No existeix la pestanya Inscripcions.');
  var values = sheet.getDataRange().getValues();
  // Mantén les files d'altres sessions intactes.
  var otherRows = [];
  for (var i = 1; i < values.length; i++) {
    if (!values[i][0]) continue;
    if (sessionId && String(values[i][1]) !== sessionId) otherRows.push(values[i]);
  }
  var out = [['ID', 'SESSION_ID', 'DATA_INSCRIPCIO', 'PARTICIPANTS', 'SONG_ID', 'ARTISTA', 'CANCO', 'ESTAT', 'ORDRE', 'HORA_INICI', 'HORA_FINAL', 'REQUEST_ID']];
  for (var o = 0; o < otherRows.length; o++) out.push(otherRows[o]);
  for (var r = 0; r < rows.length; r++) {
    var row = rows[r];
    out.push([
      row.id, row.sessionId,
      row.dataInscripcio ? new Date(row.dataInscripcio) : '',
      _safeSheetText(row.participants), row.songId,
      _safeSheetText(row.artist), _safeSheetText(row.title),
      row.status, row.order,
      row.horaInici ? new Date(row.horaInici) : '',
      row.horaFinal ? new Date(row.horaFinal) : '',
      row.requestId
    ]);
  }
  sheet.clear();
  sheet.getRange(1, 1, out.length, 12).setValues(out);
  sheet.getRange(1, 1, 1, 12).setFontWeight('bold');
}

/** Renumbera l'ORDRE de les inscripcions pendents (1..n) segons l'ordre del array. */
function _renumberPending(rows, orderedIds) {
  var byId = {};
  for (var i = 0; i < rows.length; i++) byId[rows[i].id] = rows[i];
  for (var j = 0; j < orderedIds.length; j++) {
    var row = byId[orderedIds[j]];
    if (row && row.status === 'PENDENT') row.order = j + 1;
  }
}

/** Invalida la memòria cau de l'estat públic. */
function _invalidatePublicStateCache() {
  try { CacheService.getScriptCache().remove(CACHE_PUBLIC_STATE); } catch (e) { /* ignore */ }
}

/** Posició d'una inscripció pendent dins la cua (1-based). */
function _positionOf(rows, row) {
  var pending = rows.filter(function (r) { return r.status === 'PENDENT'; });
  pending.sort(function (a, b) { return a.order - b.order; });
  for (var i = 0; i < pending.length; i++) {
    if (pending[i].id === row.id) return i + 1;
  }
  return pending.length;
}

/**
 * API PÚBLICA — Estat del karaoke (cançó actual + 4 properes + comptadors).
 * Amb memòria cau curta. No exposa inscripcions històriques.
 */
function getPublicState() {
  try {
    var cache = CacheService.getScriptCache();
    var cached = cache.get(CACHE_PUBLIC_STATE);
    if (cached) return JSON.parse(cached);

    var sessionId = _ensureActiveSession();
    var rows = _readSessionInscriptions(sessionId);
    var config = _getConfigMap();

    var current = null;
    var pending = [];
    var completed = 0, cancelled = 0;
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (r.status === 'SONANT') {
        current = { id: r.id, title: r.title, artist: r.artist, participants: r.participants, startedAt: r.horaInici };
      } else if (r.status === 'PENDENT') {
        pending.push(r);
      } else if (r.status === 'COMPLETADA') completed++;
      else if (r.status === 'CANCEL·LADA') cancelled++;
    }
    pending.sort(function (a, b) { return a.order - b.order; });
    var next = pending.slice(0, 4).map(function (r) {
      return { id: r.id, title: r.title, artist: r.artist, participants: r.participants };
    });

    var state = _ok({
      karaokeName: config.NOM_KARAOKE || 'KARAOKE · EL PLA',
      centerName: config.NOM_CENTRE || "Institut Pla de l'Estany",
      sessionName: _sessionNameById(sessionId),
      sessionId: sessionId,
      open: String(config.INSCRIPCIONS_OBERTES).toUpperCase() === 'SI',
      interval: Number(config.INTERVAL_ACTUALITZACIO) || 10,
      publicUrl: _getPublicUrl(),
      current: current,
      next: next,
      counts: { total: rows.length, pending: pending.length, completed: completed, cancelled: cancelled },
      serverTime: new Date().toISOString()
    });
    cache.put(CACHE_PUBLIC_STATE, JSON.stringify(state), CACHE_PUBLIC_TTL);
    return state;
  } catch (e) {
    return _error('No s\'ha pogut obtenir l\'estat: ' + e.message, 'STATE_ERROR');
  }
}

/** Nom de sessió a partir de l'ID. */
function _sessionNameById(sessionId) {
  var ss = _getSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_SESSIONS);
  if (!sheet) return '';
  var values = sheet.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][0]) === sessionId) return String(values[i][1] || '');
  }
  return '';
}

/**
 * API PÚBLICA — Inscripció d'una cançó.
 * Idempotent per requestId (protegeix dobles clics i reintents).
 */
function registerSong(requestId, songId, participants) {
  try {
    requestId = _cleanUserText(requestId, 60);
    participants = _cleanUserText(participants, 120);
    if (!requestId) return _error('Falta l\'identificador de la petició.', 'INVALID');
    if (!participants) return _error('Escriu el nom o noms de qui cantarà.', 'INVALID');
    if (participants.length < 2) return _error('El nom ha de tenir almenys 2 caràcters.', 'INVALID');

    var config = _getConfigMap();
    if (String(config.INSCRIPCIONS_OBERTES).toUpperCase() !== 'SI') {
      return _error('Les inscripcions estan tancades.', 'CLOSED');
    }

    var lock = LockService.getScriptLock();
    lock.waitLock(15000);
    try {
      var sessionId = _ensureActiveSessionUnlocked();
      var rows = _readSessionInscriptions(sessionId);

      // Idempotència: mateixa request ja processada.
      for (var d = 0; d < rows.length; d++) {
        if (rows[d].requestId === requestId) {
          return _ok({ duplicate: true, inscriptionId: rows[d].id, position: _positionOf(rows, rows[d]) });
        }
      }

      // Valida que la cançó existeix al catàleg.
      if (!_songExists(songId)) {
        return _error('Aquesta cançó ja no existeix al catàleg. Torna-ho a provar.', 'SONG_NOT_FOUND');
      }
      var catalog = getCatalog();
      var song = null;
      for (var c = 0; c < catalog.songs.length; c++) {
        if (catalog.songs[c].id === songId) { song = catalog.songs[c]; break; }
      }

      var maxOrder = 0;
      for (var m = 0; m < rows.length; m++) {
        if (rows[m].status === 'PENDENT' && rows[m].order > maxOrder) maxOrder = rows[m].order;
      }

      var row = {
        id: 'ins_' + Date.now().toString(36) + '_' + Utilities.getUuid().replace(/-/g, '').slice(0, 8),
        sessionId: sessionId,
        dataInscripcio: new Date().toISOString(),
        participants: participants,
        songId: songId,
        artist: song ? song.artist : '',
        title: song ? song.title : '',
        status: 'PENDENT',
        order: maxOrder + 1,
        horaInici: '',
        horaFinal: '',
        requestId: requestId
      };
      rows.push(row);
      _writeSessionInscriptions(sessionId, rows);
      _invalidatePublicStateCache();

      return _ok({
        duplicate: false,
        inscriptionId: row.id,
        position: _positionOf(rows, row),
        title: row.title,
        artist: row.artist
      });
    } finally {
      lock.releaseLock();
    }
  } catch (e) {
    return _error('No s\'ha pogut registrar la inscripció: ' + e.message, 'REGISTER_ERROR');
  }
}

/**
 * API ADMIN — Següent cançó.
 * expectedCurrentId: ID de la cançó que l'admin creu que sona (o '' si cap).
 * requestId: idempotència de l'operació.
 */
function _adminNextSong(password, expectedCurrentId, requestId) {
  var auth = _checkAdmin(password);
  if (!auth.ok) return auth;
  try {
    var lock = LockService.getScriptLock();
    lock.waitLock(15000);
    try {
      var sessionId = _ensureActiveSessionUnlocked();
      var rows = _readSessionInscriptions(sessionId);

      // Idempotència de l'operació.
      requestId = _cleanUserText(requestId, 60);
      if (requestId) {
        for (var d = 0; d < rows.length; d++) {
          if (rows[d].requestId === requestId && rows[d].status === 'SONANT') {
            return _ok({ duplicate: true, current: _currentOf(rows) });
          }
        }
      }

      var current = null;
      for (var i = 0; i < rows.length; i++) {
        if (rows[i].status === 'SONANT') { current = rows[i]; break; }
      }

      // Comprovació d'estat esperat: evita salts involuntaris per doble clic.
      var currentId = current ? current.id : '';
      if (String(expectedCurrentId || '') !== currentId) {
        return _error('La cua ha canviat. Actualitza la vista i torna-ho a provar.', 'STATE_CONFLICT');
      }

      if (current) {
        current.status = 'COMPLETADA';
        current.horaFinal = new Date().toISOString();
      }

      var pending = rows.filter(function (r) { return r.status === 'PENDENT'; });
      pending.sort(function (a, b) { return a.order - b.order; });

      if (pending.length === 0) {
        _writeSessionInscriptions(sessionId, rows);
        _invalidatePublicStateCache();
        return _ok({ current: null, warning: 'No queden més cançons a la cua. El karaoke ha acabat!' });
      }

      var next = pending[0];
      next.status = 'SONANT';
      next.horaInici = new Date().toISOString();
      next.requestId = requestId || next.requestId;
      _renumberPending(rows, pending.slice(1).map(function (r) { return r.id; }));
      _writeSessionInscriptions(sessionId, rows);
      _invalidatePublicStateCache();
      return _ok({ current: _currentOf(rows), warning: '' });
    } finally {
      lock.releaseLock();
    }
  } catch (e) {
    return _error('Error en canviar de cançó: ' + e.message, 'NEXT_ERROR');
  }
}

/** Retorna la cançó SONANT actual (o null). */
function _currentOf(rows) {
  for (var i = 0; i < rows.length; i++) {
    if (rows[i].status === 'SONANT') {
      return { id: rows[i].id, title: rows[i].title, artist: rows[i].artist, participants: rows[i].participants, startedAt: rows[i].horaInici };
    }
  }
  return null;
}

/** API ADMIN — Estat complet per al panell. */
function _adminGetState(password) {
  var auth = _checkAdmin(password);
  if (!auth.ok) return auth;
  try {
    var sessionId = _ensureActiveSession();
    var rows = _readSessionInscriptions(sessionId);
    var config = _getConfigMap();
    var pending = rows.filter(function (r) { return r.status === 'PENDENT'; });
    pending.sort(function (a, b) { return a.order - b.order; });
    var completed = rows.filter(function (r) { return r.status === 'COMPLETADA'; });
    var cancelled = rows.filter(function (r) { return r.status === 'CANCEL·LADA'; });
    var catalogCount = 0;
    try { catalogCount = getCatalog().total || 0; } catch (e) { catalogCount = -1; }

    return _ok({
      sessionId: sessionId,
      sessionName: _sessionNameById(sessionId),
      karaokeName: config.NOM_KARAOKE,
      centerName: config.NOM_CENTRE,
      open: String(config.INSCRIPCIONS_OBERTES).toUpperCase() === 'SI',
      interval: Number(config.INTERVAL_ACTUALITZACIO) || 10,
      publicUrl: _getPublicUrl(),
      current: _currentOf(rows),
      pending: pending.map(_publicRow),
      completed: completed.map(_publicRow),
      cancelled: cancelled.map(_publicRow),
      all: rows.map(_publicRow),
      counts: {
        total: rows.length,
        pending: pending.length,
        completed: completed.length,
        cancelled: cancelled.length,
        catalog: catalogCount
      },
      serverTime: new Date().toISOString()
    });
  } catch (e) {
    return _error('Error en carregar l\'estat d\'administració: ' + e.message, 'ADMIN_STATE_ERROR');
  }
}

function _publicRow(r) {
  return {
    id: r.id, participants: r.participants, artist: r.artist, title: r.title,
    status: r.status, order: r.order,
    dataInscripcio: r.dataInscripcio, horaInici: r.horaInici, horaFinal: r.horaFinal
  };
}

/** API ADMIN — Reordenar la cua (array d'IDs en el nou ordre). */
function _adminReorderQueue(password, orderedIds) {
  var auth = _checkAdmin(password);
  if (!auth.ok) return auth;
  try {
    var lock = LockService.getScriptLock();
    lock.waitLock(15000);
    try {
      var sessionId = _ensureActiveSessionUnlocked();
      var rows = _readSessionInscriptions(sessionId);
      var pending = rows.filter(function (r) { return r.status === 'PENDENT'; });
      pending.sort(function (a, b) { return a.order - b.order; });

      if (!Array.isArray(orderedIds) || orderedIds.length !== pending.length) {
        return _error('L\'ordre enviat no coincideix amb la cua actual.', 'INVALID_ORDER');
      }
      var pendingIds = pending.map(function (r) { return r.id; }).sort();
      var sentIds = orderedIds.slice().sort();
      for (var i = 0; i < pendingIds.length; i++) {
        if (pendingIds[i] !== sentIds[i]) return _error('Hi ha IDs desconeguts a l\'ordre enviat.', 'INVALID_ORDER');
      }
      _renumberPending(rows, orderedIds);
      _writeSessionInscriptions(sessionId, rows);
      _invalidatePublicStateCache();
      return _ok({ reordered: true });
    } finally {
      lock.releaseLock();
    }
  } catch (e) {
    return _error('Error en reordenar: ' + e.message, 'REORDER_ERROR');
  }
}

/** API ADMIN — Mou una inscripció: up | down | top | bottom. */
function _adminMoveInscription(password, id, direction) {
  var auth = _checkAdmin(password);
  if (!auth.ok) return auth;
  try {
    var lock = LockService.getScriptLock();
    lock.waitLock(15000);
    try {
      var sessionId = _ensureActiveSessionUnlocked();
      var rows = _readSessionInscriptions(sessionId);
      var pending = rows.filter(function (r) { return r.status === 'PENDENT'; });
      pending.sort(function (a, b) { return a.order - b.order; });
      var idx = -1;
      for (var i = 0; i < pending.length; i++) {
        if (pending[i].id === id) { idx = i; break; }
      }
      if (idx === -1) return _error('Inscripció no trobada a la cua.', 'NOT_FOUND');

      var ids = pending.map(function (r) { return r.id; });
      if (direction === 'up' && idx > 0) {
        var t = ids[idx - 1]; ids[idx - 1] = ids[idx]; ids[idx] = t;
      } else if (direction === 'down' && idx < ids.length - 1) {
        var t2 = ids[idx + 1]; ids[idx + 1] = ids[idx]; ids[idx] = t2;
      } else if (direction === 'top' && idx > 0) {
        ids.splice(idx, 1); ids.unshift(id);
      } else if (direction === 'bottom' && idx < ids.length - 1) {
        ids.splice(idx, 1); ids.push(id);
      } else {
        return _error('No es pot moure en aquesta direcció.', 'NO_MOVE');
      }
      _renumberPending(rows, ids);
      _writeSessionInscriptions(sessionId, rows);
      _invalidatePublicStateCache();
      return _ok({ moved: true });
    } finally {
      lock.releaseLock();
    }
  } catch (e) {
    return _error('Error en moure: ' + e.message, 'MOVE_ERROR');
  }
}

/** API ADMIN — Editar el nom dels participants. */
function _adminUpdateParticipants(password, id, participants) {
  var auth = _checkAdmin(password);
  if (!auth.ok) return auth;
  participants = _cleanUserText(participants, 120);
  if (!participants || participants.length < 2) return _error('El nom ha de tenir almenys 2 caràcters.', 'INVALID');
  try {
    var lock = LockService.getScriptLock();
    lock.waitLock(15000);
    try {
      var sessionId = _ensureActiveSessionUnlocked();
      var rows = _readSessionInscriptions(sessionId);
      var found = false;
      for (var i = 0; i < rows.length; i++) {
        if (rows[i].id === id) { rows[i].participants = participants; found = true; break; }
      }
      if (!found) return _error('Inscripció no trobada.', 'NOT_FOUND');
      _writeSessionInscriptions(sessionId, rows);
      _invalidatePublicStateCache();
      return _ok({ updated: true });
    } finally {
      lock.releaseLock();
    }
  } catch (e) {
    return _error('Error en actualitzar: ' + e.message, 'UPDATE_ERROR');
  }
}

/** API ADMIN — Cancel·lar una inscripció. */
function _adminCancelInscription(password, id) {
  var auth = _checkAdmin(password);
  if (!auth.ok) return auth;
  try {
    var lock = LockService.getScriptLock();
    lock.waitLock(15000);
    try {
      var sessionId = _ensureActiveSessionUnlocked();
      var rows = _readSessionInscriptions(sessionId);
      var found = false;
      for (var i = 0; i < rows.length; i++) {
        if (rows[i].id === id && rows[i].status !== 'COMPLETADA') {
          rows[i].status = 'CANCEL·LADA';
          found = true;
          break;
        }
      }
      if (!found) return _error('Inscripció no trobada o ja completada.', 'NOT_FOUND');
      _writeSessionInscriptions(sessionId, rows);
      _invalidatePublicStateCache();
      return _ok({ cancelled: true });
    } finally {
      lock.releaseLock();
    }
  } catch (e) {
    return _error('Error en cancel·lar: ' + e.message, 'CANCEL_ERROR');
  }
}

/** API ADMIN — Afegir una inscripció manualment. */
function _adminAddInscription(password, songId, participants) {
  var auth = _checkAdmin(password);
  if (!auth.ok) return auth;
  participants = _cleanUserText(participants, 120);
  if (!participants || participants.length < 2) return _error('El nom ha de tenir almenys 2 caràcters.', 'INVALID');
  try {
    var lock = LockService.getScriptLock();
    lock.waitLock(15000);
    try {
      var sessionId = _ensureActiveSessionUnlocked();
      var rows = _readSessionInscriptions(sessionId);
      if (!_songExists(songId)) return _error('La cançó no existeix al catàleg.', 'SONG_NOT_FOUND');
      var catalog = getCatalog();
      var song = null;
      for (var c = 0; c < catalog.songs.length; c++) {
        if (catalog.songs[c].id === songId) { song = catalog.songs[c]; break; }
      }
      var maxOrder = 0;
      for (var m = 0; m < rows.length; m++) {
        if (rows[m].status === 'PENDENT' && rows[m].order > maxOrder) maxOrder = rows[m].order;
      }
      rows.push({
        id: 'ins_' + Date.now().toString(36) + '_' + Utilities.getUuid().replace(/-/g, '').slice(0, 8),
        sessionId: sessionId,
        dataInscripcio: new Date().toISOString(),
        participants: participants,
        songId: songId,
        artist: song ? song.artist : '',
        title: song ? song.title : '',
        status: 'PENDENT',
        order: maxOrder + 1,
        horaInici: '', horaFinal: '',
        requestId: _newRequestId()
      });
      _writeSessionInscriptions(sessionId, rows);
      _invalidatePublicStateCache();
      return _ok({ added: true });
    } finally {
      lock.releaseLock();
    }
  } catch (e) {
    return _error('Error en afegir: ' + e.message, 'ADD_ERROR');
  }
}

/** API ADMIN — Obrir/tancar inscripcions. */
function _adminSetInscriptionsOpen(password, open) {
  var auth = _checkAdmin(password);
  if (!auth.ok) return auth;
  _setConfig('INSCRIPCIONS_OBERTES', open ? 'SI' : 'NO');
  _invalidatePublicStateCache();
  return _ok({ open: !!open });
}

/** API ADMIN — Canviar el nom del karaoke / centre / interval. */
function _adminUpdateSettings(password, settings) {
  var auth = _checkAdmin(password);
  if (!auth.ok) return auth;
  if (settings.karaokeName) _setConfig('NOM_KARAOKE', _cleanUserText(settings.karaokeName, 80));
  if (settings.centerName) _setConfig('NOM_CENTRE', _cleanUserText(settings.centerName, 120));
  if (settings.interval) {
    var iv = Math.max(3, Math.min(120, Number(settings.interval) || 10));
    _setConfig('INTERVAL_ACTUALITZACIO', String(iv));
  }
  if (settings.publicUrl !== undefined) _setConfig('URL_PUBLICA', _cleanUserText(settings.publicUrl, 300));
  _invalidatePublicStateCache();
  return _ok({ updated: true });
}
