// Promeut un compte existant en administrateur et le marque comme vérifié.
// Usage : node scripts/createAdmin.js <email>
require("dotenv").config();
const mongoose = require("mongoose");
const User = require("../models/User");

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const run = async () => {
  const email = (process.argv[2] || "").trim();

  if (!email) {
    console.error("Usage : node scripts/createAdmin.js <email>");
    return 1;
  }

  if (!process.env.MONGO_URI) {
    console.error("MONGO_URI est vide : renseignez-le dans le fichier .env");
    return 1;
  }

  await mongoose.connect(process.env.MONGO_URI);

  // recherche insensible à la casse, l'email est enregistré tel que saisi à l'inscription
  const user = await User.findOne({ email: new RegExp(`^${escapeRegex(email)}$`, "i") });

  if (!user) {
    console.error(`Aucun compte trouvé pour "${email}". Créez d'abord le compte via la page d'inscription du site, puis relancez cette commande.`);
    return 1;
  }

  user.isAdmin = true;
  user.isVerified = true;
  await user.save();

  console.log(`${user.email} est maintenant administrateur (compte vérifié).`);
  return 0;
};

run()
  .catch((error) => {
    console.error("Erreur :", error.message);
    return 1;
  })
  .then(async (code) => {
    await mongoose.disconnect().catch(() => {});
    process.exit(code);
  });
