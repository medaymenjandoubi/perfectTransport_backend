require("dotenv").config();
const express = require("express");
const cors = require("cors");
const morgan = require("morgan");
const cookieParser = require("cookie-parser");
const helmet = require("helmet");
const authRoutes = require("./routes/Auth");
const messageRoutes = require("./routes/Message");
const devisRoutes = require("./routes/Devis");
const userRoutes = require("./routes/User");
const siteImageRoutes = require("./routes/SiteImage");
const { UPLOAD_DIR } = require("./utils/ImageStorage");
const { connectToDB } = require("./database/db");

// server init
const server = express();

// database connection
connectToDB();

// derrière nginx : nécessaire pour que les limiteurs (middleware/RateLimit.js) comptent par vraie IP de client
// (X-Forwarded-For posé par nginx) et non par IP du proxy, sinon tous les visiteurs partageraient le même compteur
if (process.env.PRODUCTION === "true") {
  server.set("trust proxy", 1);
}

// ORIGIN accepte une ou plusieurs origines séparées par des virgules
const allowedOrigins = (process.env.ORIGIN || "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

// middlewares
server.use(helmet());
server.use(
  cors({
    origin: allowedOrigins,
    credentials: true,
    // Content-Disposition : le front lit le nom du fichier de l'export CSV (l'API est sur une autre origine)
    exposedHeaders: ["X-Total-Count", "Content-Disposition"],
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
  })
);
server.use(express.json());
server.use(cookieParser());
server.use(morgan("tiny"));

// images du site : le nom du fichier change à chaque remplacement, donc cache très long.
// cross-origin pour /uploads uniquement : le front, sur une autre origine, doit pouvoir afficher les images.
server.use(
  "/uploads",
  (req, res, next) => {
    res.set("Cross-Origin-Resource-Policy", "cross-origin");
    next();
  },
  express.static(UPLOAD_DIR, { maxAge: "365d", immutable: true, index: false, dotfiles: "ignore" })
);

// routeMiddleware
server.use("/auth", authRoutes); // limiteurs par route : voir routes/Auth.js
server.use("/users", userRoutes);
server.use("/site-images", siteImageRoutes);
server.use("/messages", messageRoutes);
server.use("/devis", devisRoutes);

server.get("/", (req, res) => {
  res.status(200).json({ message: "running" });
});

const PORT = process.env.PORT || 8000;

// le serveur HTTP est exporté pour les tests (npm test)
module.exports = server.listen(PORT, () => {
  console.log(`server [STARTED] ~ http://localhost:${PORT}`);
});
