const User = require("../models/User");

// à placer après verifyToken : l'admin est vérifié en base, pas seulement dans le JWT
exports.verifyAdmin = async (req, res, next) => {
  try {
    const user = await User.findById(req.user?._id).select("isAdmin isVerified");

    if (!user || !user.isAdmin || !user.isVerified) {
      return res.status(403).json({ message: "Accès réservé aux administrateurs" });
    }

    next();
  } catch (error) {
    console.log(error);
    res.status(500).json({ message: "Internal Server Error" });
  }
};

// à placer après verifyToken : autorise l'utilisateur concerné par :id (ou un admin)
exports.verifySelfOrAdmin = async (req, res, next) => {
  try {
    if (String(req.user?._id) === String(req.params.id)) {
      return next();
    }

    const user = await User.findById(req.user?._id).select("isAdmin");
    if (user?.isAdmin) {
      return next();
    }

    return res.status(403).json({ message: "Accès interdit" });
  } catch (error) {
    console.log(error);
    res.status(500).json({ message: "Internal Server Error" });
  }
};
