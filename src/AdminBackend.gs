/**
 * AdminBackend.gs — Funcions d'administració amb validació d'autorització.
 * (Renomat des d'Admin.gs perquè Apps Script no permet Admin.gs + Admin.html.)
 * Totes comproven la contrasenya (desada a PropertiesService) abans d'actuar.
 */

/** Validació d'inici de sessió d'administració (el client no guarda la contrasenya més enllà de la sessió). */
function _adminLogin(password) {
  var auth = _checkAdmin(password);
  if (!auth.ok) return auth;
  return _ok({ authenticated: true, serverTime: new Date().toISOString() });
}

/** Crea una sessió nova (admin). */
function _adminCreateSession(password, name) {
  var auth = _checkAdmin(password);
  if (!auth.ok) return auth;
  return _createSession(name);
}

/** Finalitza la sessió activa (admin). */
function _adminEndSession(password) {
  var auth = _checkAdmin(password);
  if (!auth.ok) return auth;
  return _endActiveSession();
}

/** Canvia el nom de la sessió (admin). */
function _adminRenameSession(password, name) {
  var auth = _checkAdmin(password);
  if (!auth.ok) return auth;
  return _renameSession(name);
}

/** Llista sessions (admin). */
function _adminListSessions(password) {
  var auth = _checkAdmin(password);
  if (!auth.ok) return auth;
  return _listSessions();
}

/** Elimina una sessió històrica amb confirmació (admin). */
function _adminDeleteSession(password, sessionId, confirmToken) {
  var auth = _checkAdmin(password);
  if (!auth.ok) return auth;
  return _deleteSession(sessionId, confirmToken);
}

/** Actualitza la memòria cau del catàleg des del Sheets (admin). */
function _adminRefreshCatalog(password) {
  var auth = _checkAdmin(password);
  if (!auth.ok) return auth;
  return _refreshCatalog();
}

/**
 * Exportació CSV de la cua/historial (admin).
 * Filtres opcionals: { status, participant, sessionId }.
 */
function _adminExportCsv(password, filters) {
  var auth = _checkAdmin(password);
  if (!auth.ok) return auth;
  try {
    filters = filters || {};
    var sessionId = filters.sessionId || _getConfig('SESSIO_ACTIVA_ID');
    var rows = _readSessionInscriptions(sessionId);
    var participantFilter = _normalizeText(filters.participant || '');
    var statusFilter = filters.status || '';

    var lines = ['ID;SESSION_ID;DATA_INSCRIPCIO;PARTICIPANTS;ARTISTA;CANCO;ESTAT;ORDRE;HORA_INICI;HORA_FINAL'];
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (statusFilter && r.status !== statusFilter) continue;
      if (participantFilter && _normalizeText(r.participants).indexOf(participantFilter) === -1) continue;
      lines.push([
        r.id, r.sessionId, _formatDateTime(r.dataInscripcio),
        _csvEscape(r.participants), _csvEscape(r.artist), _csvEscape(r.title),
        r.status, r.order, _formatDateTime(r.horaInici), _formatDateTime(r.horaFinal)
      ].join(';'));
    }
    return _ok({ csv: lines.join('\r\n'), count: lines.length - 1 });
  } catch (e) {
    return _error('Error en exportar: ' + e.message, 'EXPORT_ERROR');
  }
}

function _csvEscape(text) {
  var s = String(text == null ? '' : text);
  if (/[";\n\r]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
  return s;
}

/**
 * Prova de càrrega controlada: simula N inscripcions seqüencials amb bloqueig
 * per comprovar el comportament amb desenes de participants simultanis.
 * (admin) — Crea inscripcions de prova i les cancel·la al final.
 */
function _adminLoadTest(password, count) {
  var auth = _checkAdmin(password);
  if (!auth.ok) return auth;
  count = Math.max(1, Math.min(50, Number(count) || 10));
  try {
    var catalog = getCatalog();
    if (!catalog.ok || !catalog.songs.length) return _error('Catàleg buit: no es pot fer la prova.', 'NO_CATALOG');
    var created = [];
    var t0 = Date.now();
    for (var i = 0; i < count; i++) {
      var song = catalog.songs[i % catalog.songs.length];
      var res = registerSong('load_' + Date.now() + '_' + i, song.id, 'Prova de càrrega ' + (i + 1));
      if (res.ok) created.push(res.inscriptionId);
    }
    var elapsed = Date.now() - t0;
    // Neteja: cancel·la les inscripcions de prova.
    var sessionId = _getConfig('SESSIO_ACTIVA_ID');
    var rows = _readSessionInscriptions(sessionId);
    var cleaned = 0;
    for (var j = 0; j < rows.length; j++) {
      if (rows[j].participants.indexOf('Prova de càrrega') === 0 && rows[j].status === 'PENDENT') {
        rows[j].status = 'CANCEL·LADA';
        cleaned++;
      }
    }
    if (cleaned) _writeSessionInscriptions(sessionId, rows);
    _invalidatePublicStateCache();
    return _ok({ created: created.length, cleaned: cleaned, elapsedMs: elapsed, perInscriptionMs: Math.round(elapsed / count) });
  } catch (e) {
    return _error('Error en la prova de càrrega: ' + e.message, 'LOADTEST_ERROR');
  }
}
