const express = require("express");
const router = express.Router();
const { createMessage, getAll, summary, updateStatus, remove } = require("../controllers/Message");
const { verifyToken } = require("../middleware/VerifyToken");
const { verifyAdmin } = require("../middleware/VerifyAdmin");
const { formLimiter, adminLimiter } = require("../middleware/RateLimit");

router
  .post("/send", formLimiter, createMessage)
  .get("/", verifyToken, verifyAdmin, getAll)
  .get("/summary", verifyToken, verifyAdmin, summary)
  .patch("/:id/status", adminLimiter, verifyToken, verifyAdmin, updateStatus)
  .delete("/:id", adminLimiter, verifyToken, verifyAdmin, remove);

module.exports = router;
