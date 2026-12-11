/**
 * Security.gs — Autenticació d'administració i limitació d'intents.
 * La contrasenya NOMÉS es desa a les propietats de l'script (PropertiesService).
 */

var ADMIN_FAIL_KEY = 'admin_fail_count';
var ADMIN_FAIL_WINDOW_MS = 10 * 60 * 1000; // 10 minuts
var ADMIN_MAX_FAILS = 10;

/**
 * Comprova la contrasenya d'administració amb limitació d'intents.
 * Retorna { ok: true } o { ok: false, error, code }.
 */
function _checkAdmin(password) {
  var cache = CacheService.getScriptCache();
  var failRaw = cache.get(ADMIN_FAIL_KEY);
  var fails = { count: 0, since: Date.now() };
  if (failRaw) {
    try { fails = JSON.parse(failRaw); } catch (e) { /* ignore */ }
  }
  if (Date.now() - fails.since > ADMIN_FAIL_WINDOW_MS) {
    fails = { count: 0, since: Date.now() };
  }
  if (fails.count >= ADMIN_MAX_FAILS) {
    return _error('Massa intents fallits. Espera 10 minuts abans de tornar-ho a provar.', 'RATE_LIMITED');
  }

  var expected = _getAdminPassword();
  if (!expected) {
    return _error('No hi ha contrasenya d\'administració configurada. Executa _setAdminPassword() a l\'editor.', 'NO_PASSWORD');
  }

  // Comparació en temps constant (bàsica).
  var a = String(password || '');
  var match = a.length === expected.length;
  for (var i = 0; i < expected.length; i++) {
    match = match && (a.charCodeAt(i) === expected.charCodeAt(i));
  }

  if (!match) {
    fails.count++;
    cache.put(ADMIN_FAIL_KEY, JSON.stringify(fails), Math.ceil(ADMIN_FAIL_WINDOW_MS / 1000));
    var remaining = Math.max(0, ADMIN_MAX_FAILS - fails.count);
    return _error('Contrasenya incorrecta. Intent restants: ' + remaining, 'UNAUTHORIZED');
  }

  cache.remove(ADMIN_FAIL_KEY);
  return { ok: true };
}

/** Verifica que una sessió d'administració és vàlida (per a crues futures). */
function _verifyAdminToken(password) {
  return _checkAdmin(password).ok;
}
