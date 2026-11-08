const express = require("express");
const router = express.Router();
const { createDevis, getAll, summary, exportCsv, updateStatus, remove } = require("../controllers/Devis");
const { verifyToken } = require("../middleware/VerifyToken");
const { verifyAdmin } = require("../middleware/VerifyAdmin");
const { formLimiter, adminLimiter } = require("../middleware/RateLimit");

// les routes fixes (summary, export) sont déclarées avant les routes à identifiant (/:id)
router
  .post("/sendDevis", formLimiter, createDevis)
  .get("/", verifyToken, verifyAdmin, getAll)
  .get("/summary", verifyToken, verifyAdmin, summary)
  .get("/export", adminLimiter, verifyToken, verifyAdmin, exportCsv)
  .patch("/:id/status", adminLimiter, verifyToken, verifyAdmin, updateStatus)
  .delete("/:id", adminLimiter, verifyToken, verifyAdmin, remove);

module.exports = router;
