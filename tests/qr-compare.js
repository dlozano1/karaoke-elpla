/**
 * qr-compare.js — Compara la matriu QR generada per QRLibrary.html
 * amb la biblioteca de referència `qrcode` (npm), nivell M.
 *
 * La biblioteca de referència tria automàticament el mode òptim
 * (numèric/alfanumèric/byte), mentre que QRLibrary.html sempre utilitza
 * el mode byte (UTF-8). Per fer una comparació justa, fem un patch del
 * mòdul de regex de la referència per forçar el mode byte.
 *
 * Ús: node tests/qr-compare.js
 */
'use strict';
const fs = require('fs');
const path = require('path');

// --- Patch: força el mode byte a la biblioteca de referència -------------
const regex = require('qrcode/lib/core/regex.js');
regex.NUMERIC = /(?!)/g;        // no coincideix mai
regex.ALPHANUMERIC = /(?!)/g;   // no coincideix mai
regex.BYTE_KANJI = /[\s\S]+/g;  // captura tota la cadena com a byte
regex.testNumeric = function () { return false; };
regex.testAlphanumeric = function () { return false; };
regex.testKanji = function () { return false; };

const QRRef = require('qrcode');

// --- Carrega QRLibrary.html i executa el script en un context simulat ----
const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'QRLibrary.html'), 'utf8');
const js = src.replace(/^[\s\S]*?<script>/, '').replace(/<\/script>[\s\S]*$/, '');
global.window = {};
eval(js);
const QR = global.window.QRCode;

const samples = [
  'https://script.google.com/macros/s/ABC123/exec',
  'https://script.google.com/macros/s/1AbCdEfGhIjKlMnOpQrStUvWxYz01234567890/exec',
  'A',
  'KARAOKE · EL PLA — Institut Pla de l\'Estany',
  'https://example.cat/una/url/molt-llarga?parametre=1234567890&altre=abcde-fghij-klmn-oprst-u',
  '0123456789'.repeat(20), // 200 bytes, prop de la capacitat màxima (v10-M = 213 bytes)
  'El meu nom és Ària i cantic al karaoke every night!',
  'URL llarga amb caràcters àccents: https://exemple.cat/karaoke?cançó=gràcies'
];

let failures = 0;
for (const text of samples) {
  const ref = QRRef.create(text, { errorCorrectionLevel: 'M' });
  const refSize = ref.modules.size;
  const refData = ref.modules.data;
  const mine = QR.generate(text);
  const size = mine.length;

  if (size !== refSize) {
    console.log(`FAIL size: "${text.slice(0, 40)}…" mine=${size} ref=${refSize}`);
    failures++;
    continue;
  }
  let diff = 0;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (mine[r][c] !== refData[r * refSize + c]) diff++;
    }
  }
  if (diff > 0) {
    console.log(`FAIL modules: "${text.slice(0, 40)}…" ${diff} mòduls diferents`);
    failures++;
  } else {
    console.log(`OK  v${(size - 17) / 4}  "${text.slice(0, 50)}"`);
  }
}

if (failures) {
  console.error(`\n${failures} cas(es) fallen.`);
  process.exit(1);
}
console.log('\nTotes les matrius coincideixen amb la biblioteca de referència.');