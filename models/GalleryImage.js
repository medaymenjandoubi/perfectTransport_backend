const mongoose = require("mongoose");
const { Schema } = mongoose;

// galerie « Nos véhicules » : liste ordonnée (champ order, de 0 à n-1), 12 images maximum
const galleryImageSchema = new Schema({
  filename: { type: String, required: true },
  thumbFilename: { type: String, required: true },
  alt: { type: String, default: "", maxlength: 200 },
  width: { type: Number },
  height: { type: Number },
  thumbWidth: { type: Number },
  thumbHeight: { type: Number },
  order: { type: Number, required: true, default: 0 },
  updatedAt: { type: Date, default: Date.now },
});

module.exports = mongoose.model("GalleryImage", galleryImageSchema);
