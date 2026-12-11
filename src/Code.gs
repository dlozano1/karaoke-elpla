/**
 * Code.gs — Enrutador principal i punt d'entrada web.
 * KARAOKE · EL PLA — Institut Pla de l'Estany
 *
 * Rutes:
 *   /exec              → vista pública dels participants
 *   /exec?view=admin   → zona d'administració
 *   /exec?view=screen  → pantalla de projecció
 */

function doGet(e) {
  var view = 'public';
  if (e && e.parameter && e.parameter.view) {
    var v = String(e.parameter.view).toLowerCase();
    if (v === 'admin' || v === 'screen') view = v;
  }

  var template;
  if (view === 'admin') {
    template = HtmlService.createTemplateFromFile('Admin');
  } else if (view === 'screen') {
    template = HtmlService.createTemplateFromFile('Screen');
  } else {
    template = HtmlService.createTemplateFromFile('Index');
  }

  template.view = view;
  return template.evaluate()
    .setTitle('KARAOKE · EL PLA')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.SAMEORIGIN);
}

/** Inclou fitxers HTML (estils i scripts compartits). */
function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

/**
 * Ping de diagnòstic: comprova que el backend respon.
 * Ús: ?action=ping (no exposa dades sensibles).
 */
function doPing() {
  return _ok({ pong: true, time: new Date().toISOString() });
}
