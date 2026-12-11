# KARAOKE · EL PLA 🎤

Aplicació web de gestió de karaoke per a l'**Institut Pla de l'Estany**.
Construïda amb **Google Apps Script (V8)** i **Google Sheets** com a base de
dades, sense servidors propis ni serveis externs de pagament.

Tres vistes des d'un mateix projecte:

| Vista | Ruta | Per a qui |
|-------|------|-----------|
| **Pública** | `/exec` | Participants que s'apunten a cantar des del mòbil |
| **Admin** | `/exec?view=admin` | L'organització de la festa |
| **Projecció** | `/exec?view=screen` | Pantalla 16:9 amb la cançó actual i el QR |

---

## Taula de continguts

1. [Requisits previs](#1-requisits-previs)
2. [Instal·lar Node.js i Clasp](#2-instal·lar-nodejs-i-clasp)
3. [Activar l'API d'Apps Script](#3-activar-lapi-dapps-script)
4. [Autenticar-se amb Clasp](#4-autenticar-se amb-clasp)
5. [Crear o vincular el projecte](#5-crear-o-vincular-el-projecte)
6. [Configurar l'ID del full de càlcul](#6-configurar-lid-del-full-de-càlcul)
7. [Pujar el codi (clasp push)](#7-pujar-el-codi-clasp-push)
8. [Inicialitzar la base de dades](#8-inicialitzar-la-base-de-dades)
9. [Definir la contrasenya d'administració](#9-definir-la-contrasenya-dadministració)
10. [Autoritzar els permisos](#10-autoritzar-els-permisos)
11. [Desplegar com a aplicació web](#11-desplegar-com-a-aplicació-web)
12. [Obtenir les tres URL](#12-obtenir-les-tres-url)
13. [Generar el QR de la vista pública](#13-generar-el-qr-de-la-vista-pública)
14. [Actualitzar l'app mantenint la mateixa URL](#14-actualitzar-lapp-mantenint-la-mateixa-url)
15. [Còpia de seguretat a GitHub](#15-còpia-de-seguretat-a-github)
16. [Restringir l'accés en acabar l'esdeveniment](#16-restringir-laccés-en-acabar-lesdeveniment)
17. [Mode de proves (base de dades de test)](#17-mode-de-proves-base-de-dades-de-test)
18. [Proves locals](#18-proves-locals)
19. [Alternativa manual (sense Clasp)](#19-alternativa-manual-sense-clasp)
20. [Estructura del projecte](#20-estructura-del-projecte)
21. [Solució de problemes](#21-solució-de-problemes)

---

## 1. Requisits previs

- Un compte de **Google** (Gmail o Workspace).
- **Node.js** (versió 18 o superior) i **npm**.
- Accés d'escriptura al full de càlcul **"Llistat Ultrastar"**
  (ID `1kymDdLroDU_AHAuSTA8MTXB0AFDy12BHidORPOZW3HM`).
  ⚠️ Aquest full **només es llegeix**; l'app hi afegeix pestanyes noves però
  **mai** modifica ni elimina les dades del catàleg ("Full 1").

## 2. Instal·lar Node.js i Clasp

**Windows**

```powershell
# Opció A: amb winget
winget install OpenJS.NodeJS.LTS

# Opció B: descarrega l'instal·lador de https://nodejs.org ( LTS )

# Després, instal·la Clasp globalment:
npm install -g @google/clasp
```

**Linux (Debian/Ubuntu)**

```bash
# Node.js (via NodeSource, LTS)
curl -fsSL https://deb.nodesource.com/setup_lts.x | sudo -E bash -
sudo apt-get install -y nodejs

# Clasp
npm install -g @google/clasp
```

Comprova que tot funciona:

```bash
node --version   # ha de mostrar v18 o superior
clasp --version
```

## 3. Activar l'API d'Apps Script

Clasp necessita un token d'API. Obre aquesta URL i **activa** l'API:

👉 <https://script.google.com/home/usersettings>

A la secció **"Google Apps Script API"**, marca **Turn on** (Activa).
Sense això, `clasp login` no podrà crear ni editar projectes.

## 4. Autenticar-se amb Clasp

```bash
clasp login
```

S'obrirà el navegador per iniciar sessió amb el compte de Google i autoritzar
Clasp. Un cop autoritzat, torna al terminal.

> Si vols usar un compte concret o desconnectar-te: `clasp login --no-localhost`
> (genera un codi per enganxar) o `clasp logout`.

## 5. Crear o vincular el projecte

Tens dues opcions segons si ja tens un projecte d'Apps Script.

**Opció A — crear un projecte nou des de zero:**

```bash
cd karaoke-elpla
clasp create --type webapp --rootDir src --title "Karaoke El Pla"
```

Això genera un fitxer `.clasp.json` amb el `scriptId` nou.

**Opció B — vincular un projecte existent:**

```bash
clasp clone <scriptIdExistent> --rootDir src
```

(o edita manualment `.clasp.json` a partir de `.clasp.json.example` i posa-hi
el `scriptId` del teu projecte.)

> El fitxer `.clasp.json` conté l'identificador del projecte. **Està al
> `.gitignore`** per no publicar-lo. El `.clasp.json.example` és la plantilla.

## 6. Configurar l'ID del full de càlcul

L'app llegeix el catàleg del full **"Llistat Ultrastar"**. Hi ha dues maneres
d'indicar-li quin full usar:

- **Recomanat:** obre el projecte a <https://script.google.com> i, a
  **Configuració del projecte → Propietats de l'script**, afegeix:
  - Propietat: `SPREADSHEET_ID`
  - Valor: `1kymDdLroDU_AHAuSTA8MTXB0AFDy12BHidORPOZW3HM`

- Si en comptes d'això el projecte Apps Script està **unit** (contiguous) al
  full de càlcul, no cal fer res: s'usa el full actiu automàticament.

> Aquesta propietat és opcional però recomanable. També la pot definir la
> funció `_setSpreadsheetId('...')` des de l'editor.

## 7. Pujar el codi (clasp push)

Des de la carpeta del projecte:

```bash
clasp push
```

Puja tots els fitxers de `src/` (codi `.gs` i plantilles `.html`). Gràcies al
`.claspignore`, **no** s'envien `tests/`, `node_modules/` ni la documentació.

## 8. Inicialitzar la base de dades

Obre el projecte a <https://script.google.com> (o `clasp open`).

A l'editor, a la barra superior de funcions, tria **`_initDatabase`** i prem
**Executa** (▶). Això crea, **només si no existeixen**, aquestes pestanyes al
full:

- **Inscripcions** — les inscripcions de cada sessió.
- **Configuracio** — paràmetres (nom del karaoke, centre, sessió activa, etc.).
- **Sessions** — historial de sessions.

La pestanya **"Full 1"** (el catàleg) **no es toca mai**.

> Si vols provar sense risc abans de fer-ho amb el full real, usa
> [`_initTestDatabase()`](#17-mode-de-proves-base-de-dades-de-test).

## 9. Definir la contrasenya d'administració

La contrasenya de la zona d'admin **no va al codi**. Es desa a les propietats
de l'script. A l'editor d'Apps Script, executa una vegada:

```javascript
_setAdminPassword('la-teva-clau-secreta');
```

Substitueix `'la-teva-clau-secreta'` per una clau real (mínim 4 caràcters;
millor llarga). Aquesta funció la desa a la propietat `ADMIN_PASSWORD`.

> A partir d'aquí, cada funció d'admin la compara **lado servidor** amb temps
> constant i aplica limitació d'intents (10 fallides → bloqueig temporal).

## 10. Autoritzar els permisos

La primera vegada que s'executi una funció que accedeix a Sheets o a les
propietats, l'Apps Script demanarà permisos:

1. Executa qualsevol funció (p. ex. `_initDatabase`).
2. Prem **Revisa permisos** → tria el compte → **Avançat** →
   **"Vés a Karaoke El Pla (no segur)"** → **Permet**.

> L'avís de "no segur" apareix perquè ets tu qui publica el script; és normal
> en projectes propis. L'app **no** comparteix el full amb tercers.

## 11. Desplegar com a aplicació web

A l'editor d'Apps Script:

1. Botó **Desplega** → **Gestiona els desplegaments** (o **Nou desplegament**).
2. Enganxa el tipus: **Aplicació web**.
3. Configura:
   - **Executar com a:** *Jo* (l'usuari que desplega).
   - **Qui pot accedir:** *Qualsevol persona* (anònim).
     - ⚠️ Si el teu Workspace ho impedeix, tria l'opció més oberta disponible.
4. **Desplega** i **autoritza** si se't demana.

Apps Script et donarà una URL del tipus:

```
https://script.google.com/macros/s/XXXXXXXXXXXX/exec
```

## 12. Obtenir les tres URL

Sobre la URL base (`.../exec`):

| Vista | URL |
|-------|-----|
| **Pública** | `https://script.google.com/macros/s/XXXX/exec` |
| **Admin** | `https://script.google.com/macros/s/XXXX/exec?view=admin` |
| **Projecció** | `https://script.google.com/macros/s/XXXX/exec?view=screen` |

Conserva la URL base: la vista pública és la que comparteixes amb els
participants (i la que codifica el QR).

## 13. Generar el QR de la vista pública

La **pantalla de projecció** genera el QR **automàticament** a partir de la
URL pública configurada (propietat `URL_PUBLICA` de la pestanya *Configuracio*,
o l'URL del desplegament). No cal cap servei extern.

Si vols un QR addicional per a cartells o xarxes:

1. Obre la vista pública.
2. Fes una captura, o bé utilitza un generador QR local per a la URL pública.

Perquè la pantalla mostri el QR correcte, assegura't que `URL_PUBLICA` apunta a
la URL `/exec` (sense `?view=`).

## 14. Actualitzar l'app mantenint la mateixa URL

Per a canvis de codi:

```bash
clasp push
```

I després, a l'editor: **Desplega → Gestiona els desplegaments → ✏️ → Versió:
Nova versió → Desplega**.

> ⚠️ Important: per mantenir **la mateixa URL** has de crear una **nova versió**
> d'un desplegament existent, **no** un desplegament nou. Si crees un desplegament
> nou, la URL canvia.

## 15. Còpia de seguretat a GitHub

El codi ja està preparat per a Git (`.gitignore` exclou `node_modules/` i
`.clasp.json`).

```bash
git init
git add .
git commit -m "KARAOKE EL PLA — versió inicial"

# Crea un repositori privat a github.com i després:
git remote add origin git@github.com:EL-TU-USUARI/karaoke-elpla.git
git branch -M main
git push -u origin main
```

> El repositori hauria de ser **privat**. El `.clasp.json` (amb el `scriptId`)
> no es puja; guarda'l fora de Git o en un gestor de contrasenyes.

## 16. Restringir l'accés en acabar l'esdeveniment

Quan acabi la festa:

1. **Tanca les inscripcions:** a la vista d'admin → *Ajustos* → **Tancar
   inscripcions**. La vista pública i la pantalla ho reflecteixen de seguida.
2. **Opcional — despublicar:** a **Gestiona els desplegaments**, pots fer el
   desplegament inactiu o eliminar-lo.
3. **Opcional — treure permisos:** si vols, retira l'accés anònim al full.

Per tornar a obrir: **Ajustos → Obrir inscripcions** (i torna a desplegar si
has despublicat).

## 17. Mode de proves (base de dades de test)

Per provar **sense tocar el full real**, executa des de l'editor:

```javascript
_initTestDatabase();
```

Això:

- Crea un **full de càlcul nou i separat** amb 6 cançons de mostra.
- Estableix la propietat `SPREADSHEET_ID` perquè l'app hi treballi.
- Crea les pestanyes necessàries i una sessió de prova.

Així pots fer servir totes les funcions (inscriure's, canviar de cançó, etc.)
sense cap risc per al catàleg real. Quan vulguis tornar al full real, esborra
la propietat `SPREADSHEET_ID` (o fes `_setSpreadsheetId('1kymDdLroDU_AHAuSTA8MTXB0AFDy12BHidORPOZW3HM')`).

## 18. Proves locals

Les proves **no necessiten Google ni xarxa**: carreguen el codi `.gs` real en
un entorn simulat.

```bash
npm install          # instal·la `qrcode` (només per a tests/qr-compare.js)
npm test             # 43 proves de backend + comparació de matrius QR
```

Per executar només una part:

```bash
npm run test:backend   # lògica del backend (catàleg, cua, sessions, seguretat...)
npm run test:qr        # verifica QRLibrary.html contra la llibreria `qrcode`
```

Totes han de passar (`0 fallits`) abans de desplegar qualsevol canvi.

## 19. Alternativa manual (sense Clasp)

Si no vols o no pots usar Clasp, pots copiar i enganxar el codi:

1. Obre <https://script.google.com> → **Nou projecte**.
2. Per a cada fitxer de `src/`:
   - Els `.gs`: crea un fitxer de script (📄 → `+` → Script) amb el mateix nom
     (sense `.gs`) i enganxa el contingut.
   - Els `.html`: crea un fitxer HTML (📄 → `+` → HTML) amb el mateix nom i
     enganxa el contingut.
   - `appsscript.json`: a **Configuració del projecte**, marca
     *"Mostrar el fitxer 'appsscript.json' en l'editor"* i enganxa-hi el contingut.
3. Segueix els passos 8–11 (inicialitzar, contrasenya, permisos, desplegar).

> Clasp és més còmode per a actualitzacions; l'alternativa manual és vàlida per
> a una instal·lació puntual.

## 20. Estructura del projecte

```
karaoke-elpla/
├── src/                    ← codi que es publica (rootDir de Clasp)
│   ├── appsscript.json
│   ├── Code.gs             Enrutador + include() + doPing()
│   ├── Utils.gs            Helpers (IDs, neteja, retries)
│   ├── Config.gs           Configuració + contrasenya admin
│   ├── Setup.gs            _initDatabase / _initTestDatabase
│   ├── Songs.gs            Catàleg + memòria cau
│   ├── Sessions.gs         Sessions (lock/unlock)
│   ├── Queue.gs            API de cua
│   ├── Security.gs         _checkAdmin + limitació
│   ├── AdminBackend.gs     Funcions admin
│   ├── Index.html          Vista pública
│   ├── Admin.html          Vista admin
│   ├── Screen.html         Vista de projecció
│   ├── Styles.html         Disseny compartit
│   ├── CommonJS.html       Llibreria JS compartida (KPE)
│   ├── PublicJS.html       Lògica de la vista pública
│   ├── AdminJS.html        Lògica de la vista admin
│   ├── ScreenJS.html       Lògica de la vista de projecció
│   └── QRLibrary.html      Generador QR autònom
├── tests/                  ← proves (no es publica)
│   ├── harness.js
│   ├── mock-appsscript.js
│   ├── backend.test.js
│   └── qr-compare.js
├── package.json
├── .claspignore
├── .clasp.json.example
├── .gitignore
├── README.md
└── AGENTS.md
```

## 21. Solució de problemes

| Síntoma | Causa probable | Solució |
|---------|----------------|---------|
| `clasp login` falla | API d'Apps Script desactivada | Activa-la a [usersettings](https://script.google.com/home/usersettings) |
| `Unable to determine rootDir` | Falta `.clasp.json` | `clasp create ...` o copia `.clasp.json.example` |
| La vista pública surt en blanc | Permisos no autoritzats | Executa `_initDatabase` i autoritza (pas 10) |
| "UNAUTHORIZED" a l'admin | Contrasenya no definida o incorrecta | Executa `_setAdminPassword('...')` |
| El QR no surt a la pantalla | `URL_PUBLICA` buida o incorrecta | Configura `URL_PUBLICA` a *Configuracio* |
| La URL canvia en actualitzar | Vas crear un desplegament nou | Fes **nova versió** del desplegament existent |
| "RATE_LIMITED" | Masses intents fallits d'admin | Espera 10 minuts o reinicia el script |
| El catàleg no apareix | `SPREADSHEET_ID` mal configurat | Revisa la propietat (pas 6) i `_refreshCatalog` |

---

## Llicència i ús

Projecte fet per a l'Institut Pla de l'Estany. El catàleg musical pertany als
seus autors; aquesta eina només el llegeix per a gestió d'activitats.

**Gaudixi el karaoke! 🎶**
