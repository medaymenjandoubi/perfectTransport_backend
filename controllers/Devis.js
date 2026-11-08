const Devis = require("../models/Devis");
const { listWithQuery, buildFilter, sortOrder } = require("../utils/ListQuery");
const { makeAdminHandlers } = require("../utils/RequestAdmin");
const { toCsv } = require("../utils/Csv");
const { notifyNewDevis } = require("../utils/Notifications");
const { normalizePhone } = require("../utils/Phone");
const { DEVIS_STATUSES, SERVICE_LABELS, STATUS_LABELS, formatDate, formatDateTime } = require("../utils/Labels");

const SEARCH_FIELDS = ["firstName", "lastName", "email", "serviceType", "message", "startAddress", "endAddress", "vehicleType"];

// champs acceptés, avec leur longueur maximale (texte), seuls les champs de cette liste sont enregistrés :
// un visiteur ne peut donc pas choisir lui-même le statut de sa demande
const TEXT_FIELDS = {
  firstName: 100,
  lastName: 100,
  email: 200,
  serviceType: 50,
  message: 5000,
  startAddress: 300,
  endAddress: 300,
  deliveryTime: 20,
  vehicleType: 100,
};
const NUMBER_FIELDS = ["workers", "trucks", "fragileItems", "totalWeight", "passengers"];
const DATE_FIELDS = ["deliveryDate", "startDate", "endDate"];
const SERVICES = Object.keys(SERVICE_LABELS);

exports.createDevis = async (req, res) => {
  try {
    const body = req.body || {};

    // Consentement RGPD obligatoire
    if (body.consent !== true) {
      return res.status(400).json({ error: "Le consentement au traitement de vos données est obligatoire" });
    }

    const { firstName, lastName, email, serviceType, startAddress, endAddress, workers, trucks, vehicleType, startDate, endDate } = body;

    // Validation de base
    if (!firstName || !lastName || !email || !serviceType) {
      return res.status(400).json({ error: "Champs obligatoires manquants" });
    }

    // Types et longueurs
    const data = { consent: true };
    for (const [field, max] of Object.entries(TEXT_FIELDS)) {
      const value = body[field];
      if (value === undefined || value === null || value === "") continue;
      if (typeof value !== "string") return res.status(400).json({ error: "Champs invalides" });
      if (value.length > max) return res.status(400).json({ error: "Un des champs est trop long" });
      data[field] = value;
    }
    for (const field of NUMBER_FIELDS) {
      const value = body[field];
      if (value === undefined || value === null || value === "") continue;
      if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
        return res.status(400).json({ error: "Valeur numérique invalide" });
      }
      data[field] = value;
    }
    for (const field of DATE_FIELDS) {
      const value = body[field];
      if (value === undefined || value === null || value === "") continue;
      if (typeof value !== "string" || Number.isNaN(Date.parse(value))) {
        return res.status(400).json({ error: "Date invalide" });
      }
      data[field] = value;
    }

    // téléphone obligatoire (français ou international), tolérant sur les espaces, points, tirets et le « + »
    if (body.phone === undefined || body.phone === null || String(body.phone).trim() === "") {
      return res.status(400).json({ error: "Le numéro de téléphone est obligatoire" });
    }
    const phone = normalizePhone(body.phone);
    if (!phone) {
      return res.status(400).json({ error: "Numéro de téléphone invalide" });
    }
    data.phone = phone;

    if (!SERVICES.includes(data.serviceType)) {
      return res.status(400).json({ error: "Type de service inconnu" });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) {
      return res.status(400).json({ error: "Adresse email invalide" });
    }

    // Validation selon service
    if (serviceType === "demenagement" && (!startAddress || !endAddress || !workers || !trucks)) {
      return res.status(400).json({ error: "Champs obligatoires pour le déménagement manquants" });
    }

    if (serviceType === "transport" && (!startAddress || !endAddress)) {
      return res.status(400).json({ error: "Champs obligatoires pour le transport manquants" });
    }

    if (serviceType === "location" && (!vehicleType || !startDate || !endDate)) {
      return res.status(400).json({ error: "Champs obligatoires pour la location manquants" });
    }

    const newDevis = new Devis(data);
    await newDevis.save();

    res.status(201).json({ message: "Devis envoyé avec succès" });

    // Notification du transporteur : après la réponse, jamais bloquante (les erreurs sont seulement journalisées).
    notifyNewDevis(newDevis);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Erreur serveur" });
  }
};

exports.getAll = async (req, res) => {
  try {
    await listWithQuery(Devis, req.query, SEARCH_FIELDS, res, DEVIS_STATUSES);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Erreur serveur" });
  }
};

const handlers = makeAdminHandlers(Devis, DEVIS_STATUSES, {
  notFound: "Demande de devis introuvable",
  deleted: "La demande de devis a été supprimée",
});
exports.summary = handlers.summary;
exports.updateStatus = handlers.updateStatus;
exports.remove = handlers.remove;

// Export CSV des devis correspondant aux filtres de la liste (recherche, statut, tri) : tous les résultats, pas seulement la page.
const EXPORT_LIMIT = 5000;
const CSV_HEADERS = [
  "Reçu le",
  "Statut",
  "Service",
  "Prénom",
  "Nom",
  "Email",
  "Téléphone",
  "Adresse de départ",
  "Adresse de destination",
  "Déménageurs",
  "Camions",
  "Objets fragiles",
  "Poids total (kg)",
  "Date de livraison",
  "Heure de livraison",
  "Type de véhicule",
  "Début de location",
  "Fin de location",
  "Passagers",
  "Message",
  "Consentement RGPD",
];

exports.exportCsv = async (req, res) => {
  try {
    const { filter, error } = buildFilter(req.query, SEARCH_FIELDS, DEVIS_STATUSES);
    if (error) return res.status(400).json({ message: error });

    const devis = await Devis.find(filter).sort({ createdAt: sortOrder(req.query) }).limit(EXPORT_LIMIT);

    const rows = devis.map((d) => [
      formatDateTime(d.createdAt),
      STATUS_LABELS[d.status || "nouveau"],
      SERVICE_LABELS[d.serviceType] || d.serviceType,
      d.firstName,
      d.lastName,
      d.email,
      d.phone,
      d.startAddress,
      d.endAddress,
      d.workers,
      d.trucks,
      d.fragileItems,
      d.totalWeight,
      formatDate(d.deliveryDate),
      d.deliveryTime,
      d.vehicleType,
      formatDate(d.startDate),
      formatDate(d.endDate),
      d.passengers,
      d.message,
      d.consent ? "Oui" : "Non",
    ]);

    const today = new Date().toISOString().slice(0, 10);
    res.set("Content-Type", "text/csv; charset=utf-8");
    res.set("Content-Disposition", `attachment; filename="devis-${today}.csv"`);
    res.set("Cache-Control", "no-store");
    res.status(200).send(toCsv(CSV_HEADERS, rows));
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Erreur serveur" });
  }
};
