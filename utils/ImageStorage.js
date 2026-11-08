const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const sharp = require("sharp");

// Dossier des images du site : en production, hors du dossier de déploiement (voir DEPLOY.md)
const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR || "./uploads");
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const MAX_WIDTH = 1920;
const THUMB_WIDTH = 480;

// Erreur destinée à l'utilisateur : message en français et code HTTP
class ImageError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

// type réel du fichier d'après ses premiers octets (le type MIME envoyé par le navigateur n'est pas fiable)
const detectType = (buf) => {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpeg";
  if (
    buf.length >= 8 &&
    buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return "png";
  }
  if (
    buf.length >= 12 &&
    buf.toString("ascii", 0, 4) === "RIFF" &&
    buf.toString("ascii", 8, 12) === "WEBP"
  ) {
    return "webp";
  }
  return null;
};

const publicUrl = (filename) =>
  `${(process.env.API_PUBLIC_URL || "").replace(/\/+$/, "")}/uploads/${filename}`;

// seuls les fichiers créés par ce module (UUID + .webp) peuvent être supprimés
const OWN_FILE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(-thumb)?\.webp$/;

const deleteFile = async (filename) => {
  if (typeof filename !== "string") return;
  const safeName = path.basename(filename);
  if (!OWN_FILE.test(safeName)) return;

  try {
    await fs.promises.unlink(path.join(UPLOAD_DIR, safeName));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
};

/**
 * Vérifie, nettoie et enregistre une image envoyée par l'administrateur.
 * L'image est TOUJOURS ré-encodée : rotation EXIF appliquée, métadonnées retirées,
 * largeur limitée à 1920 px, WebP qualité 80. withThumbnail ajoute une miniature de 480 px.
 * Renvoie { filename, width, height, thumbFilename?, thumbWidth?, thumbHeight? }.
 */
const saveImage = async (buffer, { withThumbnail = false } = {}) => {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new ImageError("Aucune image reçue. Choisissez un fichier.", 400);
  }

  if (!detectType(buffer)) {
    throw new ImageError("Format non pris en charge : utilisez JPG, PNG ou WebP.", 415);
  }

  let main;
  let thumb;
  try {
    const source = () => sharp(buffer, { failOn: "error", limitInputPixels: 50_000_000 }).rotate();

    main = await source()
      .resize({ width: MAX_WIDTH, withoutEnlargement: true })
      .webp({ quality: 80 })
      .toBuffer({ resolveWithObject: true });

    if (withThumbnail) {
      thumb = await source()
        .resize({ width: THUMB_WIDTH, withoutEnlargement: true })
        .webp({ quality: 75 })
        .toBuffer({ resolveWithObject: true });
    }
  } catch (error) {
    throw new ImageError("Cette image est illisible ou abîmée. Essayez avec un autre fichier.", 422);
  }

  const id = crypto.randomUUID();
  const filename = `${id}.webp`;
  const written = [];

  try {
    await fs.promises.writeFile(path.join(UPLOAD_DIR, filename), main.data, { flag: "wx" });
    written.push(filename);

    const result = { filename, width: main.info.width, height: main.info.height };

    if (thumb) {
      const thumbFilename = `${id}-thumb.webp`;
      await fs.promises.writeFile(path.join(UPLOAD_DIR, thumbFilename), thumb.data, { flag: "wx" });
      written.push(thumbFilename);
      Object.assign(result, {
        thumbFilename,
        thumbWidth: thumb.info.width,
        thumbHeight: thumb.info.height,
      });
    }

    return result;
  } catch (error) {
    await Promise.all(written.map((name) => deleteFile(name).catch(() => {})));
    throw error;
  }
};

module.exports = { UPLOAD_DIR, ImageError, saveImage, deleteFile, publicUrl, detectType };
