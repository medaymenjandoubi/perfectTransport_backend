const mongoose = require("mongoose");
const { Schema } = mongoose;
const { DEVIS_STATUSES } = require("../utils/Labels");

const devisSchema = new Schema({
  firstName: { type: String, required: true },
  lastName: { type: String, required: true },
  email: { type: String, required: true },
  phone: { type: String }, // obligatoire à la création d'un devis ; absent des anciens devis
  serviceType: { type: String, required: true }, // demenagement, transport, location
  message: { type: String },
  consent: { type: Boolean, default: false }, // consentement RGPD

  // Suivi par l'administrateur. Les anciens documents n'ont pas ce champ : ils sont traités comme « nouveau ».
  status: { type: String, enum: DEVIS_STATUSES, default: "nouveau" },

  // Champs déménagement
  startAddress: { type: String },
  endAddress: { type: String },
  workers: { type: Number },
  trucks: { type: Number },
  fragileItems: { type: Number },

  // Champs transport
  totalWeight: { type: Number },
  deliveryDate: { type: Date },
  deliveryTime: { type: String },

  // Champs location
  vehicleType: { type: String },
  startDate: { type: Date },
  endDate: { type: Date },
  passengers: { type: Number },

}, { timestamps: true });

module.exports = mongoose.model("Devis", devisSchema);
