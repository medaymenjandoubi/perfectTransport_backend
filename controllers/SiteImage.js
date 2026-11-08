const mongoose = require("mongoose");
const SiteImage = require("../models/SiteImage");
const GalleryImage = require("../models/GalleryImage");
const { SLOTS, MAX_GALLERY_IMAGES } = require("../utils/ImageSlots");
const { ImageError, saveImage, deleteFile, publicUrl } = require("../utils/ImageStorage");

const GENERIC_ERROR = "Une erreur est survenue, veuillez réessayer plus tard.";

// description de l'image : texte simple, 200 caractères maximum
const cleanAlt = (value) =>
  typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 200) : "";

const slotView = (doc) => ({
  url: publicUrl(doc.filename),
  alt: doc.alt || "",
  width: doc.width,
  height: doc.height,
  updatedAt: doc.updatedAt,
});

const galleryView = (doc) => ({
  id: String(doc._id),
  url: publicUrl(doc.filename),
  thumbUrl: publicUrl(doc.thumbFilename),
  alt: doc.alt || "",
  width: doc.width,
  height: doc.height,
  thumbWidth: doc.thumbWidth,
  thumbHeight: doc.thumbHeight,
  order: doc.order,
});

const fail = (res, error) => {
  if (error instanceof ImageError) {
    return res.status(error.status).json({ message: error.message });
  }
  console.log(error);
  return res.status(500).json({ message: GENERIC_ERROR });
};

const listGallery = async () => (await GalleryImage.find({}).sort({ order: 1 })).map(galleryView);

// réécrit les positions 0..n-1 (après une suppression ou un déplacement)
const renumber = async (docs) => {
  const operations = docs
    .map((doc, index) => ({ doc, index }))
    .filter(({ doc, index }) => doc.order !== index)
    .map(({ doc, index }) => ({ updateOne: { filter: { _id: doc._id }, update: { $set: { order: index } } } }));

  if (operations.length) await GalleryImage.bulkWrite(operations);
};

// ---- lecture publique : emplacements personnalisés + galerie, avec URL complètes
exports.getAll = async (req, res) => {
  try {
    const [slotDocs, gallery] = await Promise.all([SiteImage.find({}), listGallery()]);

    const slots = {};
    for (const doc of slotDocs) slots[doc.slot] = slotView(doc);

    res.set("Cache-Control", "no-cache");
    res.status(200).json({ slots, gallery });
  } catch (error) {
    fail(res, error);
  }
};

// ---- emplacements
exports.putSlot = async (req, res) => {
  let saved;
  try {
    const { slot } = req.params;
    const alt = req.body?.alt !== undefined ? cleanAlt(req.body.alt) : undefined;

    // sans fichier : mise à jour de la description seule
    if (!req.file) {
      if (alt === undefined) {
        return res.status(400).json({ message: "Aucune image reçue. Choisissez un fichier." });
      }
      const updated = await SiteImage.findOneAndUpdate(
        { slot },
        { alt, updatedAt: new Date() },
        { new: true }
      );
      if (!updated) {
        return res.status(404).json({ message: "Aucune photo personnalisée à décrire : ajoutez d'abord une photo." });
      }
      return res.status(200).json(slotView(updated));
    }

    saved = await saveImage(req.file.buffer);

    // l'ancien fichier n'est supprimé qu'une fois le nouveau enregistré
    const previous = await SiteImage.findOneAndUpdate(
      { slot },
      {
        slot,
        filename: saved.filename,
        alt: alt ?? "",
        width: saved.width,
        height: saved.height,
        updatedAt: new Date(),
      },
      { upsert: true, new: false, setDefaultsOnInsert: true }
    );
    if (previous) await deleteFile(previous.filename);

    res.status(200).json(
      slotView({ filename: saved.filename, alt: alt ?? "", width: saved.width, height: saved.height, updatedAt: new Date() })
    );
  } catch (error) {
    if (saved) await deleteFile(saved.filename).catch(() => {});
    fail(res, error);
  }
};

// retour à l'image d'origine (celle du code)
exports.deleteSlot = async (req, res) => {
  try {
    const removed = await SiteImage.findOneAndDelete({ slot: req.params.slot });
    if (removed) await deleteFile(removed.filename);
    res.status(200).json({ message: "L'image d'origine est rétablie." });
  } catch (error) {
    fail(res, error);
  }
};

// ---- galerie « Nos véhicules »
exports.addGalleryImage = async (req, res) => {
  let saved;
  try {
    if (!req.file) {
      return res.status(400).json({ message: "Aucune image reçue. Choisissez un fichier." });
    }

    const count = await GalleryImage.countDocuments({});
    if (count >= MAX_GALLERY_IMAGES) {
      return res.status(409).json({ message: `La galerie est limitée à ${MAX_GALLERY_IMAGES} photos. Supprimez-en une avant d'en ajouter.` });
    }

    saved = await saveImage(req.file.buffer, { withThumbnail: true });

    const created = await GalleryImage.create({
      filename: saved.filename,
      thumbFilename: saved.thumbFilename,
      alt: cleanAlt(req.body?.alt),
      width: saved.width,
      height: saved.height,
      thumbWidth: saved.thumbWidth,
      thumbHeight: saved.thumbHeight,
      order: count,
    });

    res.status(201).json({ image: galleryView(created), gallery: await listGallery() });
  } catch (error) {
    if (saved) {
      await deleteFile(saved.filename).catch(() => {});
      await deleteFile(saved.thumbFilename).catch(() => {});
    }
    fail(res, error);
  }
};

exports.updateGalleryImage = async (req, res) => {
  try {
    const { id } = req.params;
    const { alt, order } = req.body || {};

    if (alt === undefined && order === undefined) {
      return res.status(400).json({ message: "Rien à modifier." });
    }

    const docs = await GalleryImage.find({}).sort({ order: 1 });
    const index = docs.findIndex((doc) => String(doc._id) === id);
    if (index === -1) {
      return res.status(404).json({ message: "Cette photo n'existe plus." });
    }

    if (alt !== undefined) {
      await GalleryImage.updateOne({ _id: docs[index]._id }, { $set: { alt: cleanAlt(alt), updatedAt: new Date() } });
    }

    if (order !== undefined) {
      // seuls un nombre ou un texte numérique sont acceptés (ni null, ni booléen, ni tableau)
      const target =
        typeof order === "number" ? order : typeof order === "string" && order.trim() !== "" ? Number(order) : NaN;
      if (!Number.isInteger(target) || target < 0 || target >= docs.length) {
        return res.status(400).json({ message: "Position invalide." });
      }
      const [moved] = docs.splice(index, 1);
      docs.splice(target, 0, moved);
      await renumber(docs);
    }

    res.status(200).json({ gallery: await listGallery() });
  } catch (error) {
    fail(res, error);
  }
};

exports.deleteGalleryImage = async (req, res) => {
  try {
    const removed = await GalleryImage.findOneAndDelete({ _id: req.params.id });
    if (!removed) {
      return res.status(404).json({ message: "Cette photo n'existe plus." });
    }

    await deleteFile(removed.filename);
    await deleteFile(removed.thumbFilename);
    await renumber(await GalleryImage.find({}).sort({ order: 1 }));

    res.status(200).json({ gallery: await listGallery() });
  } catch (error) {
    fail(res, error);
  }
};

exports.isValidSlot = (slot) => SLOTS.includes(slot);
exports.isValidId = (id) => mongoose.isValidObjectId(id) && String(id).length === 24;
