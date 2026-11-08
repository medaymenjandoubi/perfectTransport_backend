const express = require("express");
const controller = require("../controllers/SiteImage");
const { verifyToken } = require("../middleware/VerifyToken");
const { verifyAdmin } = require("../middleware/VerifyAdmin");
const { uploadImage } = require("../middleware/UploadImage");
const { uploadLimiter } = require("../middleware/RateLimit");
const router = express.Router();

// l'emplacement et l'identifiant sont vérifiés avant tout traitement : aucune valeur de l'URL n'atteint le système de fichiers
router.param("slot", (req, res, next, slot) => {
  if (!controller.isValidSlot(slot)) {
    return res.status(404).json({ message: "Emplacement d'image inconnu." });
  }
  next();
});
router.param("id", (req, res, next, id) => {
  if (!controller.isValidId(id)) {
    return res.status(400).json({ message: "Identifiant de photo invalide." });
  }
  next();
});

// écriture : limitation de débit, puis administrateur connecté, puis lecture du fichier
const adminWrite = [uploadLimiter, verifyToken, verifyAdmin];

router
  .get("/", controller.getAll)
  .post("/gallery", ...adminWrite, uploadImage, controller.addGalleryImage)
  .patch("/gallery/:id", ...adminWrite, controller.updateGalleryImage)
  .delete("/gallery/:id", ...adminWrite, controller.deleteGalleryImage)
  .put("/:slot", ...adminWrite, uploadImage, controller.putSlot)
  .delete("/:slot", ...adminWrite, controller.deleteSlot);

module.exports = router;
