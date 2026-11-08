// Libellés français partagés par l'email de notification et l'export CSV.
exports.SERVICE_LABELS = {
  demenagement: "Déménagement",
  transport: "Transport et livraison",
  location: "Location de véhicule",
};

exports.STATUS_LABELS = {
  nouveau: "Nouveau",
  en_cours: "En cours",
  lu: "Lu",
  traite: "Traité",
};

exports.DEVIS_STATUSES = ["nouveau", "en_cours", "traite"];
exports.MESSAGE_STATUSES = ["nouveau", "lu", "traite"];

const dateTime = new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Paris" });
const dateOnly = new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeZone: "Europe/Paris" });

exports.formatDateTime = (value) => (value ? dateTime.format(new Date(value)) : "");
exports.formatDate = (value) => (value ? dateOnly.format(new Date(value)) : "");
