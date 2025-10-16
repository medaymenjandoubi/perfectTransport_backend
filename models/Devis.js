const mongoose = require("mongoose");
const { Schema } = mongoose;

const devisSchema = new Schema({
  firstName: { type: String, required: true },
  lastName: { type: String, required: true },
  email: { type: String, required: true },
  serviceType: { type: String, required: true }, // demenagement, transport, location
  message: { type: String },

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
