// Pagination, recherche, filtre par statut et tri par date pour les listes admin (devis, messages).
// Paramètres : page (défaut 1), limit (défaut 10, max 100), search, status (un des statuts du modèle, sinon tous),
// sort = "asc" | "desc" (défaut desc, sur createdAt).
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Les anciens documents n'ont pas de champ status : ils comptent comme « nouveau ».
exports.statusCondition = (status) =>
  status === "nouveau" ? { $or: [{ status: "nouveau" }, { status: { $exists: false } }] } : { status };

// Retourne { filter } ou { error } (statut inconnu).
exports.buildFilter = (query, searchFields, statuses = []) => {
  const conditions = [];

  const search = typeof query.search === "string" ? query.search.trim().slice(0, 100) : "";
  if (search) {
    const regex = new RegExp(escapeRegex(search), "i");
    conditions.push({ $or: searchFields.map((field) => ({ [field]: regex })) });
  }

  const status = typeof query.status === "string" ? query.status.trim() : "";
  if (status && status !== "tous") {
    if (!statuses.includes(status)) return { error: "Statut inconnu" };
    conditions.push(exports.statusCondition(status));
  }

  return { filter: conditions.length ? { $and: conditions } : {} };
};

exports.sortOrder = (query) => (query.sort === "asc" ? 1 : -1);

exports.listWithQuery = async (Model, query, searchFields, res, statuses = []) => {
  const page = Math.max(parseInt(query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(parseInt(query.limit, 10) || 10, 1), 100);

  const { filter, error } = exports.buildFilter(query, searchFields, statuses);
  if (error) return res.status(400).json({ message: error });

  const [total, results] = await Promise.all([
    Model.countDocuments(filter),
    Model.find(filter)
      .sort({ createdAt: exports.sortOrder(query) })
      .skip((page - 1) * limit)
      .limit(limit),
  ]);

  res.set("X-Total-Count", total);
  res.status(200).json(results);
};
