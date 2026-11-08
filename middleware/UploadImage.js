const multer = require("multer");

const MAX_UPLOAD_SIZE = 15 * 1024 * 1024; // 15 Mo en entrée, l'image est ensuite ré-encodée
const ALLOWED_MIME = ["image/jpeg", "image/png", "image/webp"];

// stockage en mémoire : le fichier est vérifié (octets magiques) et ré-encodé par sharp avant toute écriture
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_SIZE, files: 1, fields: 5, fieldSize: 2048 },
  fileFilter: (req, file, cb) => {
    if (!ALLOWED_MIME.includes(file.mimetype)) {
      const error = new Error("UNSUPPORTED_TYPE");
      error.code = "UNSUPPORTED_TYPE";
      return cb(error);
    }
    cb(null, true);
  },
}).single("image");

// middleware : lit le champ « image » du formulaire multipart, erreurs en français
exports.uploadImage = (req, res, next) => {
  upload(req, res, (error) => {
    if (!error) return next();

    if (error.code === "LIMIT_FILE_SIZE") {
      return res.status(413).json({ message: "Cette image est trop lourde (15 Mo maximum)." });
    }
    if (error.code === "UNSUPPORTED_TYPE") {
      return res.status(415).json({ message: "Format non pris en charge : utilisez JPG, PNG ou WebP." });
    }
    if (error.code === "LIMIT_UNEXPECTED_FILE" || error.code === "LIMIT_FILE_COUNT") {
      return res.status(400).json({ message: "Envoyez une seule image à la fois." });
    }
    return res.status(400).json({ message: "L'envoi de l'image a échoué. Réessayez." });
  });
};

exports.MAX_UPLOAD_SIZE = MAX_UPLOAD_SIZE;
