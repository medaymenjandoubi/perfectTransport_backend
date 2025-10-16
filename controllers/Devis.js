const Devis = require("../models/Devis");

exports.createDevis = async (req, res) => {
  try {
    const {
      firstName,
      lastName,
      email,
      serviceType,
      message,
      startAddress,
      endAddress,
      workers,
      trucks,
      fragileItems,
      totalWeight,
      deliveryDate,
      deliveryTime,
      vehicleType,
      startDate,
      endDate,
      passengers
    } = req.body;

    // Validation de base
    if (!firstName || !lastName || !email || !serviceType) {
      return res.status(400).json({ error: "Champs obligatoires manquants" });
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

    const newDevis = new Devis(req.body);
    await newDevis.save();

    res.status(201).json({ message: "Devis envoyé avec succès" });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Erreur serveur" });
  }
};
