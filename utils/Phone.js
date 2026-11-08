// Numéro de téléphone « raisonnable », français ou international : chiffres, espaces, points, tirets, parenthèses,
// et un « + » seulement au début ; entre 8 et 15 chiffres (maximum du format international E.164).
// Exemples acceptés : 06 12 34 56 78, 0612345678, +33 6 12 34 56 78, +33 (0)6.12.34.56.78, 0033 6 12 34 56 78, +1 202-555-0143.
// Retourne le numéro nettoyé (espaces compactés) ou null s'il est refusé.
exports.normalizePhone = (value) => {
  if (typeof value !== "string") return null;
  const text = value.trim().replace(/\s+/g, " ");
  if (!/^\+?[\d ().-]+$/.test(text)) return null;
  const digits = text.replace(/\D/g, "").length;
  return digits >= 8 && digits <= 15 ? text : null;
};
