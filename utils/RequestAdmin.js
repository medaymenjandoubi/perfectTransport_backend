// Actions d'administration communes aux devis et aux messages : résumé par statut, changement de statut, suppression.
const { isValidId } = require("./ObjectId");
const { statusCondition } = require("./ListQuery");

exports.makeAdminHandlers = (Model, statuses, labels) => ({
  summary: async (req, res) => {
    try {
      const numbers = await Promise.all(statuses.map((status) => Model.countDocuments(statusCondition(status))));
      const counts = Object.fromEntries(statuses.map((status, index) => [status, numbers[index]]));
      res.status(200).json({ counts, total: numbers.reduce((sum, n) => sum + n, 0) });
    } catch (error) {
      console.error(error);
      res.status(500).json({ message: "Erreur serveur" });
    }
  },

  updateStatus: async (req, res) => {
    try {
      if (!isValidId(req.params.id)) return res.status(400).json({ message: "Identifiant invalide" });

      const status = req.body?.status;
      if (typeof status !== "string" || !statuses.includes(status)) {
        return res.status(400).json({ message: "Statut invalide" });
      }

      const updated = await Model.findByIdAndUpdate(req.params.id, { status }, { new: true });
      if (!updated) return res.status(404).json({ message: labels.notFound });

      res.status(200).json(updated);
    } catch (error) {
      console.error(error);
      res.status(500).json({ message: "Erreur serveur" });
    }
  },

  remove: async (req, res) => {
    try {
      if (!isValidId(req.params.id)) return res.status(400).json({ message: "Identifiant invalide" });

      const deleted = await Model.findByIdAndDelete(req.params.id);
      if (!deleted) return res.status(404).json({ message: labels.notFound });

      res.status(200).json({ message: labels.deleted });
    } catch (error) {
      console.error(error);
      res.status(500).json({ message: "Erreur serveur" });
    }
  },
});
