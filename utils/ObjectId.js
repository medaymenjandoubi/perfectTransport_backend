const mongoose = require("mongoose");

// identifiant MongoDB de 24 caractères hexadécimaux (isValidObjectId seul accepte aussi des chaînes de 12 caractères)
exports.isValidId = (id) => typeof id === "string" && mongoose.isValidObjectId(id) && id.length === 24;
