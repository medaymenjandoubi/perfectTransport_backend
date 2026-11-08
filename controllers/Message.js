const Message = require("../models/Message");
const { listWithQuery } = require("../utils/ListQuery");
const { makeAdminHandlers } = require("../utils/RequestAdmin");
const { notifyNewMessage } = require("../utils/Notifications");
const { MESSAGE_STATUSES } = require("../utils/Labels");

exports.createMessage = async (req, res) => {
  try {
    const { name, lastName, email, phone, serviceType, subject, description, consent } = req.body;

    // Validation
    const isFilled = (value, max) =>
      typeof value === "string" && value.trim().length > 0 && value.length <= max;

    if (
      !isFilled(name, 100) ||
      !isFilled(lastName, 100) ||
      !isFilled(email, 200) ||
      !isFilled(phone, 30) ||
      !isFilled(serviceType, 50) ||
      !isFilled(subject, 200) ||
      !isFilled(description, 5000) ||
      consent !== true
    ) {
      return res.status(400).json({ error: "Tous les champs sont obligatoires et le consentement RGPD doit être accepté" });
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: "Adresse email invalide" });
    }

    // seuls ces champs sont enregistrés : le statut est toujours « nouveau » à la création
    const newMessage = new Message({ name, lastName, email, phone, serviceType, subject, description, consent });
    await newMessage.save();

    res.status(201).json({ message: "Message envoyé avec succès" });

    // Notification du transporteur : après la réponse, jamais bloquante (les erreurs sont seulement journalisées).
    notifyNewMessage(newMessage);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Erreur serveur" });
  }
};

exports.getAll = async (req, res) => {
  try {
    await listWithQuery(
      Message,
      req.query,
      ["name", "lastName", "email", "phone", "serviceType", "subject", "description"],
      res,
      MESSAGE_STATUSES
    );
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Erreur serveur" });
  }
};

const handlers = makeAdminHandlers(Message, MESSAGE_STATUSES, {
  notFound: "Message introuvable",
  deleted: "Le message a été supprimé",
});
exports.summary = handlers.summary;
exports.updateStatus = handlers.updateStatus;
exports.remove = handlers.remove;
