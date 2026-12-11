/**
 * Utils.gs — Funcions auxiliars generals.
 * KARAOKE · EL PLA — Institut Pla de l'Estany
 */

/** ID d'operació/request: prefixe + timestamp + aleatori. */
function _newRequestId() {
  return 'req_' + Date.now().toString(36) + '_' + Utilities.getUuid().replace(/-/g, '').slice(0, 12);
}

/** ID estable per a una cançó: hash SHA-256 d'artista|títol (no depèn de la fila). */
function _songId(artist, title) {
  var raw = String(artist).trim() + '|' + String(title).trim();
  var digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, raw, Utilities.Charset.UTF_8);
  var hex = '';
  for (var i = 0; i < 8; i++) {
    hex += ('0' + (digest[i] & 0xff).toString(16)).slice(-2);
  }
  return 'sng_' + hex;
}

/** Normalitza text per a cerques: minúscules i sense accents. */
function _normalizeText(text) {
  return String(text == null ? '' : text)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Valida i neteja un text d'usuari (noms de participants, etc.). */
function _cleanUserText(text, maxLength) {
  if (text == null) return '';
  var s = String(text).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ' ');
  s = s.replace(/\s+/g, ' ').trim();
  if (s.length > maxLength) s = s.slice(0, maxLength);
  return s;
}

/** Evita fórmules malicioses a Google Sheets (prefix amb apòstrof). */
function _safeSheetText(text) {
  var s = String(text == null ? '' : text);
  if (/^[=+\-@\t\r]/.test(s)) return "'" + s;
  return s;
}

/** Retorna una resposta d'error estructurada. */
function _error(message, code) {
  return { ok: false, error: message, code: code || 'ERROR' };
}

/** Retorna una resposta d'èxit estructurada. */
function _ok(data) {
  var res = { ok: true };
  if (data) {
    for (var k in data) {
      if (Object.prototype.hasOwnProperty.call(data, k)) res[k] = data[k];
    }
  }
  return res;
}

/** Executa una funció amb reintents progressius per errors temporals. */
function _withRetry(fn, attempts, baseDelayMs) {
  attempts = attempts || 3;
  baseDelayMs = baseDelayMs || 300;
  var lastErr = null;
  for (var i = 0; i < attempts; i++) {
    try {
      return fn();
    } catch (e) {
      lastErr = e;
      var msg = String(e && e.message ? e.message : e);
      var retryable = /quota|exceeded|temporar|network|timeout|service|internal|busy|locked/i.test(msg);
      if (!retryable || i === attempts - 1) throw e;
      Utilities.sleep(baseDelayMs * Math.pow(2, i) + Math.floor(Math.random() * 200));
    }
  }
  throw lastErr;
}

/** Data/hora formateada en català (dd/MM/yyyy HH:mm:ss). */
function _formatDateTime(date) {
  if (!date) return '';
  var d = new Date(date);
  function p(n) { return ('0' + n).slice(-2); }
  return p(d.getDate()) + '/' + p(d.getMonth() + 1) + '/' + d.getFullYear() + ' ' +
    p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
}
