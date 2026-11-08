const mongoose = require("mongoose");
const { Schema } = mongoose;
const { SLOTS } = require("../utils/ImageSlots");

const siteImageSchema = new Schema({
  slot: { type: String, required: true, unique: true, enum: SLOTS },
  filename: { type: String, required: true },
  alt: { type: String, default: "", maxlength: 200 },
  width: { type: Number },
  height: { type: Number },
  updatedAt: { type: Date, default: Date.now },
});

module.exports = mongoose.model("SiteImage", siteImageSchema);
