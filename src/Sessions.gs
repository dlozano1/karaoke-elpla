/**
 * Sessions.gs — Gestió de sessions de karaoke. Només n'hi pot haver una d'activa.
 *
 * IMPORTANT: el LockService d'Apps Script NO és reentrant. Per això cada
 * funció que muta es divideix en:
 *   - una entrada pública que PREN el lock (una sola vegada), i
 *   - un nucli _xxxUnlocked que NO pren el lock i pot ser cridat des de
 *     dins d'una altra operació que ja té el lock (evita deadlock).
 */

/** Crea una sessió nova i la marca com a activa (tanca l'anterior). */
function _createSession(name) {
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    return _createSessionUnlocked(name);
  } finally {
    lock.releaseLock();
  }
}

/** Nucli de creació de sessió (sense lock). */
function _createSessionUnlocked(name) {
  var cleanName = _cleanUserText(name, 80) || ('Karaoke ' + _formatDateTime(new Date()));
  var ss = _getSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_SESSIONS);
  if (!sheet) throw new Error('No existeix la pestanya Sessions.');

  // Tanca la sessió activa anterior (sense eliminar inscripcions).
  var activeId = _getConfig('SESSIO_ACTIVA_ID');
  if (activeId) _endSessionRow(sheet, activeId);

  var id = 'ses_' + Date.now().toString(36) + '_' + Utilities.getUuid().replace(/-/g, '').slice(0, 8);
  sheet.appendRow([id, _safeSheetText(cleanName), new Date(), '', 'ACTIVA']);
  _setConfig('SESSIO_ACTIVA_ID', id);
  _invalidatePublicStateCache();
  return _ok({ sessionId: id, name: cleanName });
}

/** Marca una fila de sessió com a finalitzada. */
function _endSessionRow(sheet, sessionId) {
  var values = sheet.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][0]) === sessionId && values[i][4] === 'ACTIVA') {
      sheet.getRange(i + 1, 4).setValue(new Date());
      sheet.getRange(i + 1, 5).setValue('FINALITZADA');
      return true;
    }
  }
  return false;
}

/** Finalitza la sessió activa. */
function _endActiveSession() {
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    return _endActiveSessionUnlocked();
  } finally {
    lock.releaseLock();
  }
}

/** Nucli de finalització de sessió (sense lock). */
function _endActiveSessionUnlocked() {
  var ss = _getSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_SESSIONS);
  if (!sheet) throw new Error('No existeix la pestanya Sessions.');
  var activeId = _getConfig('SESSIO_ACTIVA_ID');
  if (!activeId) return _error('No hi ha cap sessió activa.', 'NO_SESSION');
  _endSessionRow(sheet, activeId);
  _setConfig('SESSIO_ACTIVA_ID', '');
  _invalidatePublicStateCache();
  return _ok({ ended: true });
}

/** Canvia el nom de la sessió activa. */
function _renameSession(name) {
  var cleanName = _cleanUserText(name, 80);
  if (!cleanName) return _error('El nom de la sessió no pot ser buit.', 'INVALID_NAME');
  var activeId = _getConfig('SESSIO_ACTIVA_ID');
  if (!activeId) return _error('No hi ha cap sessió activa.', 'NO_SESSION');
  var ss = _getSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_SESSIONS);
  var values = sheet.getDataRange().getValues();
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][0]) === activeId) {
      sheet.getRange(i + 1, 2).setValue(_safeSheetText(cleanName));
      _invalidatePublicStateCache();
      return _ok({ name: cleanName });
    }
  }
  return _error('Sessió activa no trobada.', 'NO_SESSION');
}

/** Llista totes les sessions (admin). */
function _listSessions() {
  var ss = _getSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_SESSIONS);
  if (!sheet) return _ok({ sessions: [] });
  var values = sheet.getDataRange().getValues();
  var sessions = [];
  for (var i = 1; i < values.length; i++) {
    if (!values[i][0]) continue;
    sessions.push({
      id: String(values[i][0]),
      name: String(values[i][1] || ''),
      start: values[i][2] ? new Date(values[i][2]).toISOString() : '',
      end: values[i][3] ? new Date(values[i][3]).toISOString() : '',
      status: String(values[i][4] || '')
    });
  }
  sessions.sort(function (a, b) { return (b.start || '').localeCompare(a.start || ''); });
  return _ok({ sessions: sessions });
}

/** Elimina explícitament una sessió i les seves inscripcions (amb confirmació al client). */
function _deleteSession(sessionId, confirmToken) {
  if (confirmToken !== 'ELIMINA') {
    return _error('Cal confirmar l\'eliminació amb el text ELIMINA.', 'CONFIRM_REQUIRED');
  }
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    return _deleteSessionUnlocked(sessionId);
  } finally {
    lock.releaseLock();
  }
}

/** Nucli d'eliminació de sessió (sense lock). */
function _deleteSessionUnlocked(sessionId) {
  var activeId = _getConfig('SESSIO_ACTIVA_ID');
  if (sessionId === activeId) {
    return _error('No es pot eliminar la sessió activa. Finalitza-la primer.', 'ACTIVE_SESSION');
  }
  var ss = _getSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_SESSIONS);
  var values = sheet.getDataRange().getValues();
  for (var i = values.length - 1; i >= 1; i--) {
    if (String(values[i][0]) === sessionId) sheet.deleteRow(i + 1);
  }
  // Elimina inscripcions d'aquesta sessió.
  var ins = ss.getSheetByName(SHEET_INSCRIPTIONS);
  if (ins) {
    var insValues = ins.getDataRange().getValues();
    for (var j = insValues.length - 1; j >= 1; j--) {
      if (String(insValues[j][1]) === sessionId) ins.deleteRow(j + 1);
    }
  }
  return _ok({ deleted: true });
}

/**
 * Assegura que hi ha una sessió activa; si no n'hi ha, en crea una.
 * Versió SENSE lock: només per a operacions que ja tenen el lock pres
 * (evita el deadlock del lock no reentrant d'Apps Script).
 */
function _ensureActiveSessionUnlocked() {
  var activeId = _getConfig('SESSIO_ACTIVA_ID');
  if (activeId) return activeId;
  var res = _createSessionUnlocked('Karaoke ' + _formatDateTime(new Date()));
  return res.ok ? res.sessionId : '';
}

/**
 * Versió amb lock (double-checked locking) per a contextos de lectura
 * (getPublicState, _adminGetState): pren el lock només si cal crear la
 * sessió, i re-comprova dins del lock per evitar curses entre peticions
 * concurrents (mai dos sessions ACTIVES).
 */
function _ensureActiveSession() {
  var activeId = _getConfig('SESSIO_ACTIVA_ID');
  if (activeId) return activeId;
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    activeId = _getConfig('SESSIO_ACTIVA_ID');
    if (activeId) return activeId;
    var res = _createSessionUnlocked('Karaoke ' + _formatDateTime(new Date()));
    return res.ok ? res.sessionId : '';
  } finally {
    lock.releaseLock();
  }
}