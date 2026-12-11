# AGENTS.md — Guia per a agents de codi

Aquest fitxer descriu el projecte **KARAOKE · EL PLA** perquè qualsevol agent
(humà o IA) pugui treballar-hi de manera segura i coherent.

## Què és això

Aplicació web de gestió de karaoke per a l'Institut Pla de l'Estany.
Tres vistes serveixdes des d'un mateix projecte de **Google Apps Script (V8)**
amb **Google Sheets** com a base de dades:

| Ruta | Vista | Ús |
|------|-------|----|
| `/exec` | Pública (`Index.html`) | Els participants s'apunten a cantar des del mòbil |
| `/exec?view=admin` | Admin (`Admin.html`) | L'organitzador gestiona la cua i les sessions |
| `/exec?view=screen` | Projecció (`Screen.html`) | Pantalla 16:9 amb la cançó actual i el QR |

## Restriccions tècniques (IMPORTANT)

- **L'únic stack permès:** Apps Script V8, Google Sheets, HTML5/CSS3/JS vanilla,
  `HtmlService`, `google.script.run`, Clasp i Git.
- **NO** afegir PHP, Firebase, servidors Node, ni serveis externs de pagament.
- **NO** afegir dependències de runtime al client. L'únicallibreria externa
  (`qrcode`, npm) és **només per a proves** i no es publica amb `clasp push`.
- Tot el text de la interfície i els missatges d'error van **en català**.

## Estructura del projecte

```
src/                  ← ÚNICAMENT això es publica amb clasp push (rootDir)
  appsscript.json     Configuració del projecte (V8, web app, fus horari)
  Code.gs             Enrutador doGet + include() + doPing()
  Utils.gs            Helpers purs (IDs, neteja de text, retries, format)
  Config.gs           Lectura/escriptura de configuració + contrasenya admin
  Setup.gs            _initDatabase / _initTestDatabase (crea pestanyes)
  Songs.gs            Catàleg des de "Full 1" + memòria cau
  Sessions.gs         Cicle de vida de sessions (patró lock/unlock)
  Queue.gs            API de cua (inscripcions, cançó actual, reordenació)
  Security.gs         _checkAdmin (temporització constant + limitació)
  Admin.gs            Funcions admin (sessions, CSV, prova de càrrega)
  Security/HTML:
  Index.html  Admin.html  Screen.html      Plantilles de les tres vistes
  Styles.html  CommonJS.html               Disseny + llibreria JS compartida
  PublicJS.html  AdminJS.html  ScreenJS.html  Lògica de cada vista
  QRLibrary.html     Generador QR autònom (mode byte, nivell M)
tests/                ← NO es publica
  harness.js          Carrega els .gs reals en un context VM amb mocks
  mock-appsscript.js  Simulació d'Apps Script (lock estrict no reentrant)
  backend.test.js     43 proves de la lògica del backend
  qr-compare.js       Verifica QRLibrary contra la llibreria `qrcode`
  check-ids.js        Comprova que cada id del JS existeix al seu HTML
```

## Regles d'or del codi backend

1. **Contrasenya admin:** NOMÉS a les propietats de l'script (`ADMIN_PASSWORD`).
   Mai al codi, mai a l'HTML, mai retornada al client. Es defineix amb
   `_setAdminPassword(password)` des de l'editor.
2. **Totes les funcions admin** comencen amb `_checkAdmin(password)` i retornen
   `{ ok:false, code:'UNAUTHORIZED' }` si falla. No oblidar-ho mai.
3. **LockService NO és reentrant.** Cada punt d'entrada que muta pren el lock
   **una sola vegada** i després crida les versions `*Unlocked` de Sessions.gs.
   Mai cridar una funció que torni a agafar el lock des d'una que ja el té.
4. **Mai dues files `SONANT`** per sessió. Els canvis d'estat es fan dins del lock.
5. **ID estable de cançó:** `sng_` + 8 bytes SHA-256 de `"artista|títol"`.
   No depèn del número de fila.
6. **Estat exacte:** `CANCEL·LADA` porta **punta mig** (U+00B7). No canviar-ho.
7. **Config:** tots els valors són cadenes; `INSCRIPCIONS_OBERTES` és `'SI'`/`'NO'`.
8. **Protecció XSS/injecció:** dades d'usuari amb `textContent` al client i
   `_safeSheetText` (prefix d'apòstrof) en escriure a Sheets.
9. **Funcions internes** porten sufix/prefix `_` (convenció; Apps Script exposa
   igualment totes les funcions globals a `google.script.run`, per això la
   seguretat real és `_checkAdmin`, no el nom).

## Dades de prova — NO tocis el full real

- El full real del catàleg és **"Llistat Ultrastar"**
  (ID `1kymDdLroDU_AHAuSTA8MTXB0AFDy12BHidORPOZW3HM`, pestanya "Full 1").
  **No s'ha de modificar ni eliminar mai** la seva data.
- Per provar sense risc, usa el mode base de dades de proves:
  `_initTestDatabase()` crea un full separat amb 6 cançons de mostra i apunta la
  propietat `SPREADSHEET_ID` cap a ell.

## Com executar les proves

```bash
npm install          # instal·la `qrcode` (només per a tests/qr-compare.js)
npm test             # backend (43 proves) + comparació QR
# o per separat:
npm run test:backend
npm run test:qr
```

Les proves del backend **no necessiten xarxa ni Google**: carreguen els `.gs`
reals amb `vm` i mocks. Si afegeixes lògica nova, afegeix proves a
`tests/backend.test.js` i fes-les passar abans de lliurar.

## Desplegar (resum; detalls al README.md)

```bash
npm i -g @google/clasp
clasp login
clasp create --type webapp --rootDir src --title "Karaoke El Pla"
cp .clasp.json.example .clasp.json   # i enganxa-hi el scriptId real
clasp push
```

Després, a l'editor d'Apps Script: executa `_initDatabase()` (o
`_initTestDatabase()` per provar), defineix la contrasenya amb
`_setAdminPassword('...')`, autoritza els permisos i publica com a **Web app**
(`Execute as: Me`, `Who has access: Anyone`).

## Abans de donar per acabat una tasca

- [ ] `npm test` passa complet (0 fallits).
- [ ] Cap `TODO`, pseudocodi ni botó mort.
- [ ] Tot el text visible en català.
- [ ] Cap credencial al codi ni al control de versions.
- [ ] El full real del catàleg intacte.
