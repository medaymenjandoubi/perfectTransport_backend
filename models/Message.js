const mongoose = require("mongoose");
const { Schema } = mongoose;
const { MESSAGE_STATUSES } = require("../utils/Labels");

const messageSchema = new Schema({
  name: { type: String, required: true },
  lastName: { type: String, required: true },
  email: { type: String, required: true },
  phone: { type: String, required: true },
  serviceType: { type: String, required: true }, // Transport / Déménagement / Location / Débarras / Autre
  subject: { type: String, required: true },
  description: { type: String, required: true },
  consent: { type: Boolean, required: true }, // RGPD
  // Suivi par l'administrateur. Les anciens documents n'ont pas ce champ : ils sont traités comme « nouveau ».
  status: { type: String, enum: MESSAGE_STATUSES, default: "nouveau" },
  createdAt: { type: Date, default: Date.now },
});

module.exports = mongoose.model("Message", messageSchema);
