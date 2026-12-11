/**
 * backend.test.js — Proves de la lògica del backend (Apps Script simulat).
 * Executar amb: node tests/backend.test.js
 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { loadBackend, createTestDatabase, DEFAULT_TEST_CATALOG } = require('./harness');

const PW = 'clau-proves-123';

let passed = 0;
let failed = 0;
const failures = [];

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log('  ✓ ' + name);
  } catch (e) {
    failed++;
    failures.push({ name, error: e });
    console.log('  ✗ ' + name);
    console.log('      ' + (e && e.message ? e.message : e));
  }
}

function section(title) {
  console.log('\n' + title);
}

/** Base de dades de test fresca amb contrasenya d'admin. */
function fresh() {
  return createTestDatabase({ adminPassword: PW });
}

/** Inscriu una cançó del catàleg (índex 0-based) i retorna la resposta. */
function signup(api, songIndex, participants, requestId) {
  const cat = api.call('getCatalog');
  const song = cat.songs[songIndex];
  return api.call('registerSong', requestId || ('req_' + Math.random().toString(36).slice(2)), song.id, participants);
}

/* ================================================================== */
section('CATÀLEG (Llistat Ultrastar, sense capçaleres)');

test('carrega el catàleg sense capçaleres i ignora files buides/incompletes/duplicades', () => {
  const { api } = fresh();
  const res = api.call('getCatalog');
  assert.strictEqual(res.ok, true);
  // 10 files de mostra - 1 buida - 1 incompleta - 1 duplicada = 7 vàlides
  assert.strictEqual(res.total, 7);
  const ids = res.songs.map(s => s.id);
  assert.strictEqual(new Set(ids).size, ids.length, 'IDs duplicats al catàleg');
  assert.ok(res.songs.every(s => /^sng_[0-9a-f]{16}$/.test(s.id)), 'format d\'ID incorrecte');
});

test('l\'ID d\'una cançó és estable i no depèn de la fila', () => {
  const { api } = fresh();
  const id1 = api.call('_songId', 'ABBA', 'Dancing Queen');
  const id2 = api.call('_songId', 'ABBA', 'Dancing Queen');
  assert.strictEqual(id1, id2);
  // Un ID no canvia si la fila es mou: hash d'artista|títol.
  assert.notStrictEqual(id1, api.call('_songId', 'ABBA', 'Mamma Mia'));
  // Format conegut: SHA-256("ABBA|Dancing Queen") primers 8 bytes.
  const crypto = require('crypto');
  const expected = 'sng_' + crypto.createHash('sha256').update('ABBA|Dancing Queen', 'utf8').digest('hex').slice(0, 16);
  assert.strictEqual(id1, expected);
});

test('la memòria cau del catàleg funciona (segona crida cached)', () => {
  const { api } = fresh();
  const first = api.call('getCatalog');
  assert.strictEqual(first.cached, false);
  const second = api.call('getCatalog');
  assert.strictEqual(second.cached, true);
  assert.strictEqual(second.total, first.total);
});

test('_refreshCatalog invalida la cau i recarrega', () => {
  const { api } = fresh();
  api.call('getCatalog'); // omple la cau
  const res = api.call('_refreshCatalog');
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.total, 7);
  const after = api.call('getCatalog');
  assert.strictEqual(after.cached, true);
});

test('cerca per artista i títol amb normalització d\'accents', () => {
  const { api } = fresh();
  // _normalizeText és la funció que usa el client per cercar.
  assert.strictEqual(api.call('_normalizeText', 'Corazón partío'), 'corazon partio');
  assert.strictEqual(api.call('_normalizeText', '  WHAM!  Last   CHRISTMAS '), 'wham! last christmas');
  // Simulem la cerca del client sobre el catàleg real:
  const cat = api.call('getCatalog').songs;
  const norm = (t) => api.call('_normalizeText', t);
  const q = norm('corazon');
  const hits = cat.filter(s => norm(s.artist).includes(q) || norm(s.title).includes(q));
  assert.strictEqual(hits.length, 1);
  assert.strictEqual(hits[0].title, 'Corazón partío');
  const q2 = norm('abba');
  assert.strictEqual(cat.filter(s => norm(s.artist).includes(q2)).length, 3);
});

test('_songExists valida IDs del catàleg', () => {
  const { api } = fresh();
  const cat = api.call('getCatalog');
  assert.strictEqual(api.call('_songExists', cat.songs[0].id), true);
  assert.strictEqual(api.call('_songExists', 'sng_0000000000000000'), false);
});

/* ================================================================== */
section('INSCRIPCIONS (vista pública)');

test('inscripció individual: desa a Sheets amb posició i còpia d\'artista/títol', () => {
  const { api } = fresh();
  const res = signup(api, 0, 'Anna');
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.duplicate, false);
  assert.strictEqual(res.position, 1);
  assert.strictEqual(res.title, 'Starstrukk');
  assert.strictEqual(res.artist, 'OH!3 feat. Katy Perry');
  // La fila existeix a la pestanya Inscripcions:
  const state = api.call('_adminGetState', PW);
  assert.strictEqual(state.ok, true);
  assert.strictEqual(state.counts.pending, 1);
  assert.strictEqual(state.pending[0].participants, 'Anna');
});

test('inscripció de grup (varis participants)', () => {
  const { api } = fresh();
  const res = signup(api, 1, 'Marc, Laia i Júlia');
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.position, 1);
  const state = api.call('_adminGetState', PW);
  assert.strictEqual(state.pending[0].participants, 'Marc, Laia i Júlia');
});

test('inscripcions simultànies: 12 participants seqüencials conserven l\'ordre', () => {
  const { api } = fresh();
  for (let i = 0; i < 12; i++) {
    const res = signup(api, i % 7, 'Participant ' + (i + 1));
    assert.strictEqual(res.ok, true, 'inscripció ' + (i + 1) + ' fallida: ' + res.error);
    assert.strictEqual(res.position, i + 1);
  }
  const state = api.call('_adminGetState', PW);
  assert.strictEqual(state.counts.pending, 12);
  const orders = state.pending.map(r => r.order);
  assert.deepStrictEqual(orders, orders.slice().sort((a, b) => a - b), 'ORDRE no creixent');
});

test('la mateixa cançó la pot triar més d\'un participant', () => {
  const { api } = fresh();
  const r1 = signup(api, 2, 'Anna');
  const r2 = signup(api, 2, 'Berta');
  assert.strictEqual(r1.ok, true);
  assert.strictEqual(r2.ok, true);
  assert.notStrictEqual(r1.inscriptionId, r2.inscriptionId);
  const state = api.call('_adminGetState', PW);
  assert.strictEqual(state.counts.pending, 2);
  assert.strictEqual(state.pending[0].title, state.pending[1].title);
});

test('doble clic en inscriure-se: mateix requestId → duplicate, sense fila extra', () => {
  const { api } = fresh();
  const rid = 'req_doble_clic_1';
  const r1 = signup(api, 0, 'Anna', rid);
  const r2 = signup(api, 0, 'Anna', rid);
  assert.strictEqual(r1.ok, true);
  assert.strictEqual(r1.duplicate, false);
  assert.strictEqual(r2.ok, true);
  assert.strictEqual(r2.duplicate, true);
  assert.strictEqual(r2.inscriptionId, r1.inscriptionId);
  const state = api.call('_adminGetState', PW);
  assert.strictEqual(state.counts.pending, 1, 'no s\'ha de duplicar la fila');
});

test('inscripció amb cançó inexistent → SONG_NOT_FOUND', () => {
  const { api } = fresh();
  const res = api.call('registerSong', 'req_x', 'sng_inexistent0000', 'Anna');
  assert.strictEqual(res.ok, false);
  assert.strictEqual(res.code, 'SONG_NOT_FOUND');
});

test('validacions: nom buit, massa curt, text netejat', () => {
  const { api } = fresh();
  assert.strictEqual(api.call('registerSong', 'r1', api.call('getCatalog').songs[0].id, '').ok, false);
  assert.strictEqual(api.call('registerSong', 'r2', api.call('getCatalog').songs[0].id, 'A').ok, false);
  // Neteja de caràcters de control i espais extra:
  const res = api.call('registerSong', 'r3', api.call('getCatalog').songs[0].id, '  Anna \t Maria  ');
  assert.strictEqual(res.ok, true);
  const state = api.call('_adminGetState', PW);
  assert.strictEqual(state.pending[0].participants, 'Anna Maria');
});

test('protecció contra fórmules: =SUM(A1) es desa com a text segur', () => {
  const { api } = fresh();
  signup(api, 0, '=SUM(A1:A5)');
  const ss = api.env.SpreadsheetApp.getActiveSpreadsheet();
  const ins = ss.getSheetByName('Inscripcions');
  const values = ins.getDataRange().getValues();
  const participantsCell = String(values[1][3]);
  assert.ok(participantsCell.startsWith("'="), 'la fórmula no s\'ha neutralitzat: ' + participantsCell);
});

/* ================================================================== */
section('CANÇÓ ACTUAL I CUA (admin)');

test('botó SEGÜENT CANÇÓ: completa l\'actual i inicia la primera pendent', () => {
  const { api } = fresh();
  signup(api, 0, 'Anna');
  signup(api, 1, 'Berta');
  signup(api, 2, 'Carles');

  const r1 = api.call('_adminNextSong', PW, '', 'op_next_1');
  assert.strictEqual(r1.ok, true);
  assert.strictEqual(r1.current.title, 'Starstrukk');
  assert.ok(r1.current.startedAt, 'HORA_INICI registrada');

  const r2 = api.call('_adminNextSong', PW, r1.current.id, 'op_next_2');
  assert.strictEqual(r2.ok, true);
  assert.strictEqual(r2.current.title, 'I Ran (So Far Away)');

  // L'estat reflecteix: 1 completada, 1 sonant, 1 pendent.
  const state = api.call('_adminGetState', PW);
  assert.strictEqual(state.counts.completed, 1);
  assert.strictEqual(state.counts.pending, 1);
  assert.strictEqual(state.current.title, 'I Ran (So Far Away)');
  assert.ok(state.completed[0].horaFinal, 'HORA_FINAL registrada');
});

test('doble clic a SEGÜENT: expectedCurrentId desactualizat → STATE_CONFLICT', () => {
  const { api } = fresh();
  signup(api, 0, 'Anna');
  signup(api, 1, 'Berta');

  const r1 = api.call('_adminNextSong', PW, '', 'op_a');
  assert.strictEqual(r1.ok, true);
  // Segon clic amb l'estat antic (com si l'admin no hagués rebut l'actualització):
  const r2 = api.call('_adminNextSong', PW, '', 'op_b');
  assert.strictEqual(r2.ok, false);
  assert.strictEqual(r2.code, 'STATE_CONFLICT');
  // I amb el mateix requestId de l'operació ja feta → duplicate (idempotent):
  const r3 = api.call('_adminNextSong', PW, r1.current.id, 'op_a');
  assert.strictEqual(r3.ok, true);
  assert.strictEqual(r3.duplicate, true);
});

test('cua buida: avís sense error', () => {
  const { api } = fresh();
  const r1 = api.call('_adminNextSong', PW, '', 'op_empty');
  assert.strictEqual(r1.ok, true);
  assert.strictEqual(r1.current, null);
  assert.ok(r1.warning, 's\'ha d\'avisar que la cua està buida');
});

test('mai hi ha dues files SONANT a la sessió', () => {
  const { api } = fresh();
  signup(api, 0, 'Anna');
  signup(api, 1, 'Berta');
  signup(api, 2, 'Carles');
  api.call('_adminNextSong', PW, '', 'op_x1');
  api.call('_adminNextSong', PW, api.call('_adminGetState', PW).current.id, 'op_x2');
  const ss = api.env.SpreadsheetApp.getActiveSpreadsheet();
  const values = ss.getSheetByName('Inscripcions').getDataRange().getValues();
  const sonant = values.slice(1).filter(r => r[7] === 'SONANT');
  assert.strictEqual(sonant.length, 1);
});

test('reordenació: _adminReorderQueue canvia l\'ordre complet', () => {
  const { api } = fresh();
  signup(api, 0, 'Anna');
  signup(api, 1, 'Berta');
  signup(api, 2, 'Carles');
  const ids = api.call('_adminGetState', PW).pending.map(r => r.id);
  const res = api.call('_adminReorderQueue', PW, [ids[2], ids[0], ids[1]]);
  assert.strictEqual(res.ok, true);
  const after = api.call('_adminGetState', PW).pending.map(r => r.id);
  // deepEqual (no deepStrictEqual): els arrays vénen del context VM del backend.
  assert.deepEqual(after, [ids[2], ids[0], ids[1]]);
});

test('reordenació invàlida: IDs desconeguts o longitud errònia → INVALID_ORDER', () => {
  const { api } = fresh();
  signup(api, 0, 'Anna');
  signup(api, 1, 'Berta');
  const ids = api.call('_adminGetState', PW).pending.map(r => r.id);
  assert.strictEqual(api.call('_adminReorderQueue', PW, [ids[0]]).code, 'INVALID_ORDER');
  assert.strictEqual(api.call('_adminReorderQueue', PW, [ids[0], 'ins_fals']).code, 'INVALID_ORDER');
});

test('mour inscripció: up / down / top / bottom', () => {
  const { api } = fresh();
  signup(api, 0, 'Anna');
  signup(api, 1, 'Berta');
  signup(api, 2, 'Carles');
  const ids = api.call('_adminGetState', PW).pending.map(r => r.id);

  api.call('_adminMoveInscription', PW, ids[2], 'up');
  assert.deepEqual(api.call('_adminGetState', PW).pending.map(r => r.id), [ids[0], ids[2], ids[1]]);

  api.call('_adminMoveInscription', PW, ids[2], 'top');
  assert.deepEqual(api.call('_adminGetState', PW).pending.map(r => r.id), [ids[2], ids[0], ids[1]]);

  api.call('_adminMoveInscription', PW, ids[2], 'bottom');
  assert.deepEqual(api.call('_adminGetState', PW).pending.map(r => r.id), [ids[0], ids[1], ids[2]]);

  api.call('_adminMoveInscription', PW, ids[0], 'down');
  assert.deepEqual(api.call('_adminGetState', PW).pending.map(r => r.id), [ids[1], ids[0], ids[2]]);

  // Moviments impossibles (després del pas 4 l'ordre és [ids[1], ids[0], ids[2]]):
  assert.strictEqual(api.call('_adminMoveInscription', PW, ids[1], 'up').code, 'NO_MOVE');
  assert.strictEqual(api.call('_adminMoveInscription', PW, ids[2], 'bottom').code, 'NO_MOVE');
  assert.strictEqual(api.call('_adminMoveInscription', PW, 'ins_inexistent', 'up').code, 'NOT_FOUND');
});

test('cancel·lació: status CANCEL·LADA i recompte actualitzat', () => {
  const { api } = fresh();
  signup(api, 0, 'Anna');
  signup(api, 1, 'Berta');
  const ids = api.call('_adminGetState', PW).pending.map(r => r.id);
  const res = api.call('_adminCancelInscription', PW, ids[0]);
  assert.strictEqual(res.ok, true);
  const state = api.call('_adminGetState', PW);
  assert.strictEqual(state.counts.cancelled, 1);
  assert.strictEqual(state.counts.pending, 1);
  assert.strictEqual(state.cancelled[0].status, 'CANCEL·LADA');
  // ID inexistent → NOT_FOUND:
  assert.strictEqual(api.call('_adminCancelInscription', PW, 'ins_inexistent').code, 'NOT_FOUND');
});

test('no es pot cancel·lar una cançó ja COMPLETADA', () => {
  const { api } = fresh();
  signup(api, 0, 'Anna');
  signup(api, 1, 'Berta');
  const r1 = api.call('_adminNextSong', PW, '', 'op_c1');
  const r2 = api.call('_adminNextSong', PW, r1.current.id, 'op_c2'); // Anna → COMPLETADA
  const completedId = api.call('_adminGetState', PW).completed[0].id;
  assert.strictEqual(api.call('_adminCancelInscription', PW, completedId).code, 'NOT_FOUND');
});

test('les 4 properes cançons de l\'estat públic s\'actualitzen en fer SEGÜENT', () => {
  const { api } = fresh();
  for (let i = 0; i < 6; i++) signup(api, i % 7, 'P' + (i + 1));
  let pub = api.call('getPublicState');
  assert.strictEqual(pub.next.length, 4);
  assert.strictEqual(pub.next[0].title, 'Starstrukk');

  api.call('_adminNextSong', PW, '', 'op_n4');
  pub = api.call('getPublicState');
  assert.strictEqual(pub.current.title, 'Starstrukk');
  assert.strictEqual(pub.next.length, 4);
  assert.strictEqual(pub.next[0].title, 'I Ran (So Far Away)');
  assert.strictEqual(pub.next[3].title, 'Mamma Mia');
});

test('editar participants i afegir inscripció manual', () => {
  const { api } = fresh();
  signup(api, 0, 'Anna');
  const id = api.call('_adminGetState', PW).pending[0].id;
  assert.strictEqual(api.call('_adminUpdateParticipants', PW, id, 'Anna i Pere').ok, true);
  assert.strictEqual(api.call('_adminGetState', PW).pending[0].participants, 'Anna i Pere');
  assert.strictEqual(api.call('_adminUpdateParticipants', PW, id, 'A').code, 'INVALID');

  const cat = api.call('getCatalog');
  assert.strictEqual(api.call('_adminAddInscription', PW, cat.songs[3].id, 'Grup Manual').ok, true);
  assert.strictEqual(api.call('_adminGetState', PW).counts.pending, 2);
  assert.strictEqual(api.call('_adminAddInscription', PW, 'sng_inexistent0000', 'Xavi').code, 'SONG_NOT_FOUND');
});

/* ================================================================== */
section('SESSONS I HISTÒRIC');

test('sessió nova: tanca l\'anterior i en crea una de activa', () => {
  const { api } = fresh();
  signup(api, 0, 'Anna');
  const oldId = api.call('_adminGetState', PW).sessionId;

  const res = api.call('_adminCreateSession', PW, 'Karaoke de Nadal');
  assert.strictEqual(res.ok, true);
  assert.notStrictEqual(res.sessionId, oldId);

  const sessions = api.call('_adminListSessions', PW).sessions;
  const old = sessions.find(s => s.id === oldId);
  assert.strictEqual(old.status, 'FINALITZADA');
  assert.ok(old.end, 'DATA_FINAL registrada');
  const active = sessions.find(s => s.id === res.sessionId);
  assert.strictEqual(active.status, 'ACTIVA');
  assert.strictEqual(active.name, 'Karaoke de Nadal');
});

test('una sessió nova comença amb la cua buida (les inscripcions anteriors queden a l\'historial)', () => {
  const { api } = fresh();
  signup(api, 0, 'Anna');
  signup(api, 1, 'Berta');
  api.call('_adminCreateSession', PW, 'Sessió 2');
  const state = api.call('_adminGetState', PW);
  assert.strictEqual(state.counts.total, 0);
  // Les inscripcions de la sessió antiga segueixen a la pestanya:
  const ss = api.env.SpreadsheetApp.getActiveSpreadsheet();
  const values = ss.getSheetByName('Inscripcions').getDataRange().getValues();
  const oldRows = values.slice(1).filter(r => r[1] && r[1] !== state.sessionId);
  assert.strictEqual(oldRows.length, 2);
});

test('finalitzar sessió: no n\'hi ha cap d\'activa', () => {
  const { api } = fresh();
  signup(api, 0, 'Anna');
  assert.strictEqual(api.call('_adminEndSession', PW).ok, true);
  assert.strictEqual(api.call('_adminEndSession', PW).code, 'NO_SESSION');
});

test('renombrar sessió activa', () => {
  const { api } = fresh();
  signup(api, 0, 'Anna');
  const res = api.call('_adminRenameSession', PW, 'Karaoke de Primavera');
  assert.strictEqual(res.ok, true);
  assert.strictEqual(api.call('getPublicState').sessionName, 'Karaoke de Primavera');
  assert.strictEqual(api.call('_adminRenameSession', PW, '').code, 'INVALID_NAME');
});

test('eliminar sessió històrica requereix confirmació ELIMINA', () => {
  const { api } = fresh();
  signup(api, 0, 'Anna');
  const oldId = api.call('_adminGetState', PW).sessionId;
  api.call('_adminCreateSession', PW, 'Sessió 2');

  assert.strictEqual(api.call('_adminDeleteSession', PW, oldId, '').code, 'CONFIRM_REQUIRED');
  // No es pot eliminar la sessió activa:
  const activeId = api.call('_adminGetState', PW).sessionId;
  assert.strictEqual(api.call('_adminDeleteSession', PW, activeId, 'ELIMINA').code, 'ACTIVE_SESSION');
  // Amb confirmació, s'elimina la històrica i les seves inscripcions:
  assert.strictEqual(api.call('_adminDeleteSession', PW, oldId, 'ELIMINA').ok, true);
  const ss = api.env.SpreadsheetApp.getActiveSpreadsheet();
  const values = ss.getSheetByName('Inscripcions').getDataRange().getValues();
  assert.strictEqual(values.slice(1).filter(r => r[1] === oldId).length, 0);
});

test('_ensureActiveSession crea una sessió si no n\'hi ha (primer ús)', () => {
  const { api } = fresh();
  api.call('_adminEndSession', PW); // tanca l'activa
  const pub = api.call('getPublicState');
  assert.strictEqual(pub.ok, true);
  assert.ok(pub.sessionId, 's\'ha de crear una sessió automàticament');
});

/* ================================================================== */
section('CONFIGURACIÓ I AJUSTOS');

test('obrir/tancar inscripcions', () => {
  const { api } = fresh();
  assert.strictEqual(api.call('_adminSetInscriptionsOpen', PW, false).ok, true);
  const res = signup(api, 0, 'Anna');
  assert.strictEqual(res.ok, false);
  assert.strictEqual(res.code, 'CLOSED');
  assert.strictEqual(api.call('getPublicState').open, false);

  assert.strictEqual(api.call('_adminSetInscriptionsOpen', PW, true).ok, true);
  assert.strictEqual(signup(api, 0, 'Anna').ok, true);
  assert.strictEqual(api.call('getPublicState').open, true);
});

test('actualitzar ajustes: nom del karaoke, centre, interval, URL pública', () => {
  const { api } = fresh();
  const res = api.call('_adminUpdateSettings', PW, {
    karaokeName: 'KARAOKE EL PLA',
    centerName: 'Institut Pla de l\'Estany',
    interval: 7,
    publicUrl: 'https://script.google.com/macros/s/ABC/exec'
  });
  assert.strictEqual(res.ok, true);
  const pub = api.call('getPublicState');
  assert.strictEqual(pub.karaokeName, 'KARAOKE EL PLA');
  assert.strictEqual(pub.interval, 7);
  assert.strictEqual(pub.publicUrl, 'https://script.google.com/macros/s/ABC/exec');
  // Interval fora de rang se limita:
  api.call('_adminUpdateSettings', PW, { interval: 999 });
  assert.strictEqual(api.call('getPublicState').interval, 120);
});

test('l\'estat públic NO exposa inscripcions històriques (només current + 4 properes + recomptes)', () => {
  const { api } = fresh();
  for (let i = 0; i < 6; i++) signup(api, i % 7, 'P' + (i + 1));
  api.call('_adminNextSong', PW, '', 'op_h1');
  const pub = api.call('getPublicState');
  assert.ok(!('all' in pub), 'no ha d\'existir el camp all');
  assert.ok(!('pending' in pub), 'no ha d\'existir la llista pendent completa');
  assert.ok(!('completed' in pub));
  assert.strictEqual(pub.next.length, 4);
  assert.ok(pub.counts.pending === 5); // 6 inscripcions − 1 sonant
});

/* ================================================================== */
section('SEGURETAT I ADMIN');

test('accés admin sense contrasenya → UNAUTHORIZED', () => {
  const { api } = fresh();
  const res = api.call('_adminGetState', 'contrasenya-equivocada');
  assert.strictEqual(res.ok, false);
  assert.strictEqual(res.code, 'UNAUTHORIZED');
});

test('totes les funcions admin exigeixen contrasenya', () => {
  const { api } = fresh();
  const bad = 'mal';
  const checks = [
    ['_adminNextSong', [bad, '', 'r']],
    ['_adminReorderQueue', [bad, []]],
    ['_adminMoveInscription', [bad, 'x', 'up']],
    ['_adminUpdateParticipants', [bad, 'x', 'nom']],
    ['_adminCancelInscription', [bad, 'x']],
    ['_adminAddInscription', [bad, 'x', 'nom']],
    ['_adminSetInscriptionsOpen', [bad, true]],
    ['_adminUpdateSettings', [bad, {}]],
    ['_adminCreateSession', [bad, 'x']],
    ['_adminEndSession', [bad]],
    ['_adminRenameSession', [bad, 'x']],
    ['_adminListSessions', [bad]],
    ['_adminDeleteSession', [bad, 'x', 'ELIMINA']],
    ['_adminRefreshCatalog', [bad]],
    ['_adminExportCsv', [bad, {}]],
    ['_adminLoadTest', [bad, 5]]
  ];
  for (const [fn, args] of checks) {
    const res = api.call(fn, ...args);
    assert.strictEqual(res.ok, false, fn + ' no ha rebutjat la contrasenya incorrecta');
    assert.ok(res.code === 'UNAUTHORIZED' || res.code === 'RATE_LIMITED', fn + ': codi inesperat ' + res.code);
  }
});

test('limitació d\'intents: 10 fallides → RATE_LIMITED', () => {
  const { api } = fresh();
  for (let i = 0; i < 10; i++) {
    const res = api.call('_adminLogin', 'mal');
    assert.strictEqual(res.ok, false);
  }
  const res = api.call('_adminLogin', PW); // encara que sigui correcta…
  assert.strictEqual(res.ok, false);
  assert.strictEqual(res.code, 'RATE_LIMITED');
  // …i qualsevol altra funció admin també es bloqueja:
  assert.strictEqual(api.call('_adminGetState', PW).code, 'RATE_LIMITED');
});

test('la contrasenya no és accessible des del client (no hi ha funció pública que la retorni)', () => {
  const { api } = fresh();
  // Les funcions públiques (getCatalog, getPublicState, registerSong) no
  // han de retornar mai dades d'admin:
  const pub = api.call('getPublicState');
  assert.ok(!('password' in pub));
  assert.ok(!JSON.stringify(pub).includes(PW));
  const cat = api.call('getCatalog');
  assert.ok(!JSON.stringify(cat).includes(PW));
});

test('_setAdminPassword valida la longitud mínima', () => {
  const { api } = fresh();
  assert.throws(() => api.call('_setAdminPassword', 'abc'), /almenys 4/);
  assert.strictEqual(api.call('_setAdminPassword', 'nova-clau-123').indexOf('configurada') > -1, true);
});

/* ================================================================== */
section('EXPORTACIÓ CSV I PROVA DE CÀRREGA');

test('exportació CSV amb filtres (status, participant)', () => {
  const { api } = fresh();
  signup(api, 0, 'Anna');
  signup(api, 1, 'Berta i Joan');
  const r1 = api.call('_adminNextSong', PW, '', 'op_csv');
  api.call('_adminNextSong', PW, r1.current.id, 'op_csv2'); // Anna → COMPLETADA

  const all = api.call('_adminExportCsv', PW, {});
  assert.strictEqual(all.ok, true);
  assert.strictEqual(all.count, 2);
  assert.ok(all.csv.includes('Starstrukk'));
  assert.ok(all.csv.split('\r\n')[0].startsWith('ID;SESSION_ID;'));

  const completed = api.call('_adminExportCsv', PW, { status: 'COMPLETADA' });
  assert.strictEqual(completed.count, 1);

  const byParticipant = api.call('_adminExportCsv', PW, { participant: 'joan' });
  assert.strictEqual(byParticipant.count, 1);
  assert.ok(byParticipant.csv.includes('Berta i Joan'));

  // Escapado de caràcters CSV:
  assert.strictEqual(api.call('_csvEscape', 'a;b'), '"a;b"');
  assert.strictEqual(api.call('_csvEscape', 'simple'), 'simple');
});

test('prova de càrrega controlada: 30 inscripcions seqüencials i neteja', () => {
  const { api } = fresh();
  const res = api.call('_adminLoadTest', PW, 30);
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.created, 30);
  assert.strictEqual(res.cleaned, 30);
  // Després de la neteja, la cua queda com abans (0 pendents):
  const state = api.call('_adminGetState', PW);
  assert.strictEqual(state.counts.pending, 0);
  assert.strictEqual(state.counts.cancelled, 30);
});

/* ================================================================== */
section('SINCRONITZACIÓ ENTRE VISTES');

test('les tres vistes coincideixen: estat públic = estat admin = pantalla', () => {
  const { api } = fresh();
  signup(api, 0, 'Anna');
  signup(api, 1, 'Berta');
  signup(api, 2, 'Carles');
  api.call('_adminNextSong', PW, '', 'op_sync');

  const pub = api.call('getPublicState');
  const adm = api.call('_adminGetState', PW);

  assert.strictEqual(pub.sessionId, adm.sessionId);
  assert.strictEqual(pub.current.id, adm.current.id);
  assert.strictEqual(pub.current.title, adm.current.title);
  assert.strictEqual(pub.counts.pending, adm.counts.pending);
  assert.strictEqual(pub.counts.completed, adm.counts.completed);
  // La pantalla usa el mateix getPublicState: next = primeres 4 pendents.
  assert.deepStrictEqual(
    pub.next.map(r => r.id),
    adm.pending.slice(0, 4).map(r => r.id)
  );
});

test('la memòria cau de l\'estat públic s\'invalida en cada mutació', () => {
  const { api } = fresh();
  signup(api, 0, 'Anna');
  const pub1 = api.call('getPublicState');
  assert.strictEqual(pub1.counts.pending, 1);
  // Segona crida immediata: ha de venir de la cau (mateix estat):
  const pub2 = api.call('getPublicState');
  assert.strictEqual(pub2.counts.pending, 1);
  // Mutació → invalida → estat nou:
  signup(api, 1, 'Berta');
  const pub3 = api.call('getPublicState');
  assert.strictEqual(pub3.counts.pending, 2);
});

/* ================================================================== */
/* Poller del client (CommonJS.html) — regressió del bug de polling  */
/* ================================================================== */

/** Carrega CommonJS.html en un context VM amb DOM i rellotge simulats. */
function loadKpe() {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'CommonJS.html'), 'utf8');
  const m = src.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(m, 'CommonJS.html ha de contenir un <script>');
  const timers = new Map();
  let seq = 0;
  const sandbox = {
    window: {},
    document: {
      hidden: false,
      getElementById: function () { return null; },
      addEventListener: function () {}
    },
    setTimeout: function (fn, delay) { const id = ++seq; timers.set(id, fn); return id; },
    clearTimeout: function (id) { timers.delete(id); }
  };
  vm.runInNewContext(m[1], sandbox);
  return { KPE: sandbox.window.KPE, timers };
}

/** Simula un tick del rellotge: executa el timer pendent (si n'hi ha). */
function firePending(timers) {
  const entries = [...timers.entries()];
  timers.clear();
  for (const [, fn] of entries) fn();
}

test('el poller crida fn() contínuament (regressió: només un cop)', () => {
  const { KPE, timers } = loadKpe();
  let calls = 0;
  const fn = function () { calls++; return { then: function (ok) { ok(); } }; };
  const poller = KPE.createPoller(fn, 5000);
  poller.start();
  assert.strictEqual(calls, 1, 'start() ha de cridar fn() immediatament');
  firePending(timers); // tick 1
  assert.strictEqual(calls, 2, 'el tick ha de tornar a cridar fn()');
  firePending(timers); // tick 2
  assert.strictEqual(calls, 3, 'el poller ha de seguir cridant fn()');
  poller.stop();
  firePending(timers); // no hi ha cap timer pendent
  assert.strictEqual(calls, 3, 'stop() no ha de programar més ticks');
});

test('el poller no crida fn() quan la pestanya està oculta', () => {
  // Carrega CommonJS amb document.hidden = true des de l'inici:
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'CommonJS.html'), 'utf8');
  const m = src.match(/<script>([\s\S]*?)<\/script>/);
  const timers = new Map();
  let seq = 0;
  const sandbox = {
    window: {},
    document: {
      hidden: true,
      getElementById: function () { return null; },
      addEventListener: function () {}
    },
    setTimeout: function (fn, delay) { const id = ++seq; timers.set(id, fn); return id; },
    clearTimeout: function (id) { timers.delete(id); }
  };
  vm.runInNewContext(m[1], sandbox);
  let calls = 0;
  const fn = function () { calls++; return { then: function (ok) { ok(); } }; };
  sandbox.window.KPE.createPoller(fn, 5000).start();
  assert.strictEqual(calls, 1, 'start() crida fn() un cop');
  firePending(timers); // tick amb document.hidden = true
  assert.strictEqual(calls, 1, 'amb la pestanya oculta no ha de cridar fn()');
  firePending(timers); // reprogramat: encara oculta
  assert.strictEqual(calls, 1, 'continua en pausa mentre la pestanya sigui oculta');
});

test('el poller respecta l\'interval dinàmic via getInterval', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'CommonJS.html'), 'utf8');
  const m = src.match(/<script>([\s\S]*?)<\/script>/);
  const timers = new Map();
  const delays = [];
  let seq = 0;
  const sandbox = {
    window: {},
    document: {
      hidden: false,
      getElementById: function () { return null; },
      addEventListener: function () {}
    },
    setTimeout: function (fn, delay) { delays.push(delay); const id = ++seq; timers.set(id, fn); return id; },
    clearTimeout: function (id) { timers.delete(id); }
  };
  vm.runInNewContext(m[1], sandbox);

  let intervalMs = 10000;
  const fn = function () { return { then: function (ok) { ok(); } }; };
  const poller = sandbox.window.KPE.createPoller(fn, 10000, {
    getInterval: function () { return intervalMs; }
  });
  poller.start();
  assert.strictEqual(delays[delays.length - 1], 10000, 'el primer cicle usa l\'interval inicial');

  intervalMs = 30000;
  firePending(timers); // tick → fn() → schedule() amb el nou interval
  assert.strictEqual(delays[delays.length - 1], 30000, 'el següent cicle usa l\'interval actualitzat');

  // Valor invàlid → cau a l'interval base (seguretat)
  intervalMs = 10;
  firePending(timers);
  assert.strictEqual(delays[delays.length - 1], 10000, 'un interval < 1 s cau a l\'interval base');
  poller.stop();
});

/* ================================================================== */
/* Resum                                                              */
/* ================================================================== */

console.log('\n──────────────────────────────────────────');
console.log('Backend: ' + passed + ' correctes, ' + failed + ' fallits');
if (failed > 0) {
  console.log('\nFallides:');
  for (const f of failures) {
    console.log('  ✗ ' + f.name);
    console.log('    ' + (f.error && f.error.stack ? f.error.stack.split('\n').slice(0, 3).join('\n    ') : f.error));
  }
  process.exit(1);
}
console.log('Totes les proves del backend han passat. ✓');