const crypto = require("crypto");

// code à 4 chiffres (1000 à 9999) tiré avec le générateur cryptographique de Node
exports.generateOTP = () => crypto.randomInt(1000, 10000).toString();
