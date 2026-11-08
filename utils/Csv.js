// Export CSV lisible par Excel : séparateur « ; » (réglage français), UTF-8 avec BOM, lignes en CRLF.
//
// Protection contre l'injection de formules : une cellule de texte qui commence par = + - @ (ou par une tabulation / un retour
// chariot) serait interprétée comme une formule à l'ouverture dans Excel. Elle est préfixée d'une apostrophe, qui force le texte.
// Les nombres (type number) ne sont pas concernés : un nombre négatif reste un nombre.
const FORMULA_START = /^[=+\-@\t\r]/;

exports.csvCell = (value) => {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";

  let text = String(value);
  if (FORMULA_START.test(text)) text = `'${text}`;

  return /[";\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

exports.toCsv = (headers, rows) =>
  "﻿" + [headers, ...rows].map((row) => row.map(exports.csvCell).join(";")).join("\r\n") + "\r\n";
