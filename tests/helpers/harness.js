// Démarre le vrai serveur Express (index.js, routes, middlewares, contrôleurs) sur un port libre, avec :
// - des modèles Mongoose simulés en mémoire (pas de base de données nécessaire)
// - un envoi d'email simulé : les emails « envoyés » sont dans harness.mails, harness.failMail(true) fait échouer l'envoi
// Usage : const h = await startApp({ production: false, limits: true }); ... await h.close();
const path = require("path");
const os = require("os");
const fs = require("fs");
const Module = require("module");
const { once } = require("events");
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");

const root = path.resolve(__dirname, "..", "..");
const oid = () => new mongoose.Types.ObjectId();
const same = (a, b) => String(a) === String(b);

// ---- filtre « à la Mongo » : champ = valeur, RegExp, $exists, $ne, $and, $or
const matches = (doc, filter) =>
  Object.entries(filter || {}).every(([key, condition]) => {
    if (key === "$and") return condition.every((c) => matches(doc, c));
    if (key === "$or") return condition.some((c) => matches(doc, c));
    const value = doc[key];
    if (condition instanceof RegExp) return condition.test(String(value ?? ""));
    if (condition && typeof condition === "object" && !(condition instanceof mongoose.Types.ObjectId)) {
      if ("$exists" in condition) return (value !== undefined) === condition.$exists;
      if ("$ne" in condition) return !same(value, condition.$ne);
    }
    return same(value, condition);
  });

const makeModel = (defaults = () => ({})) => {
  const docs = [];
  const hydrate = (raw) => ({ ...defaults(), ...raw });
  const withToObject = (doc) => Object.defineProperty(doc, "toObject", { value: () => ({ ...doc }), enumerable: false });
  const thenable = (value) => {
    const promise = Promise.resolve(value);
    promise.select = async () => value;
    return promise;
  };

  class Model {
    constructor(data) {
      Object.assign(this, { _id: oid() }, defaults(), data);
      Object.defineProperty(this, "toObject", { value: () => ({ ...this }), enumerable: false });
    }
    async save() {
      docs.push(this);
    }
    static get docs() {
      return docs;
    }
    static find(filter = {}) {
      let result = docs.filter((d) => matches(d, filter)).map((d) => withToObject(hydrate(d)));
      const query = {
        sort(spec) {
          const [[field, dir]] = Object.entries(spec);
          result = [...result].sort((a, b) => (new Date(a[field]) - new Date(b[field])) * dir);
          return query;
        },
        skip(n) { result = result.slice(n); return query; },
        limit(n) { result = result.slice(0, n); return query; },
        then(resolve, reject) { return Promise.resolve(result).then(resolve, reject); },
      };
      return query;
    }
    static async countDocuments(filter = {}) {
      return docs.filter((d) => matches(d, filter)).length;
    }
    static findById(id) {
      const found = docs.find((d) => same(d._id, id));
      return thenable(found ? withToObject(hydrate(found)) : null);
    }
    static async findOne(filter) {
      const found = docs.find((d) => matches(d, filter));
      return found ? withToObject(hydrate(found)) : null;
    }
    static async findByIdAndUpdate(id, update) {
      const found = docs.find((d) => same(d._id, id));
      if (!found) return null;
      Object.assign(found, update);
      return withToObject(hydrate(found));
    }
    static async findByIdAndDelete(id) {
      const i = docs.findIndex((d) => same(d._id, id));
      return i < 0 ? null : docs.splice(i, 1)[0];
    }
    static async deleteMany(filter) {
      for (let i = docs.length - 1; i >= 0; i--) if (matches(docs[i], filter)) docs.splice(i, 1);
    }
  }
  return Model;
};

// port : 0 = port libre (tests) ; origin : origines CORS autorisées (la première sert aux liens des emails)
exports.startApp = async ({ production = false, limits = true, port: wantedPort = 0, origin = "http://localhost:3000,https://exemple.fr" } = {}) => {
  const uploads = fs.mkdtempSync(path.join(os.tmpdir(), "pt-test-"));
  Object.assign(process.env, {
    PORT: String(wantedPort),
    SECRET_KEY: "test-secret",
    ORIGIN: origin,
    UPLOAD_DIR: uploads,
    API_PUBLIC_URL: "http://localhost",
    MONGO_URI: "mongodb://127.0.0.1:1/none",
    PRODUCTION: production ? "true" : "false",
    LOGIN_TOKEN_EXPIRATION: "1h",
    COOKIE_EXPIRATION_DAYS: "1",
    OTP_EXPIRATION_TIME: "120000",
    PASSWORD_RESET_EXPIRATION_TIME: "900000",
    EMAIL: "envoi@exemple.fr",
  });
  delete process.env.NOTIFY_EMAIL;

  const models = {
    User: makeModel(() => ({ isVerified: false, isAdmin: false })),
    Devis: makeModel(() => ({ status: "nouveau", createdAt: new Date() })),
    Message: makeModel(() => ({ status: "nouveau", createdAt: new Date() })),
    OTP: makeModel(),
    PasswordResetToken: makeModel(),
  };
  const empty = makeModel();

  const mails = [];
  const state = { failMail: false, mailDelay: 0 };

  const passthrough = (req, res, next) => next();
  const stubs = {
    "/models/User": models.User,
    "/models/Devis": models.Devis,
    "/models/Message": models.Message,
    "/models/OTP": models.OTP,
    "/models/PasswordResetToken": models.PasswordResetToken,
    "/models/SiteImage": empty,
    "/models/GalleryImage": empty,
    "/database/db": { connectToDB: () => {} },
    "/utils/Emails": {
      sendMail: async (to, subject, html, options = {}) => {
        if (state.mailDelay) await new Promise((resolve) => setTimeout(resolve, state.mailDelay));
        if (state.failMail) throw new Error("SMTP indisponible");
        mails.push({ to, subject, html, ...options });
      },
    },
  };
  if (!limits) {
    stubs["/middleware/RateLimit"] = {
      authLimiters: Object.fromEntries(["login", "signup", "verifyOtp", "resendOtp", "forgotPassword", "resetPassword"].map((k) => [k, passthrough])),
      accountLimiter: passthrough,
      uploadLimiter: passthrough,
      adminLimiter: passthrough,
      formLimiter: passthrough,
    };
  }

  const original = Module._load;
  Module._load = function (request, parent, ...rest) {
    // dotenv : le fichier .env réel n'est jamais lu par les tests ; morgan : pas de journal des requêtes
    if (request === "dotenv") return { config: () => ({}) };
    if (request === "morgan") return () => (req, res, next) => next();
    if (request.startsWith(".")) {
      const resolved = path.resolve(path.dirname(parent.filename), request).split(path.sep).join("/");
      for (const [suffix, stub] of Object.entries(stubs)) if (resolved.endsWith(suffix)) return stub;
    }
    return original.call(this, request, parent, ...rest);
  };

  const server = require(path.join(root, "index.js"));
  if (!server.listening) await once(server, "listening");
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;

  const request = async (method, url, { body, cookie, headers = {} } = {}) => {
    const response = await fetch(base + url, {
      method,
      headers: {
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(cookie ? { Cookie: cookie } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    // octets bruts : response.text() retire le BOM UTF-8, qu'il faut pouvoir vérifier
    const bytes = Buffer.from(await response.arrayBuffer());
    const text = bytes.toString("utf8");
    let json = null;
    try { json = JSON.parse(text); } catch { /* réponse non JSON (CSV) */ }
    return { status: response.status, headers: response.headers, text, bytes, json };
  };

  const addUser = async ({ name = "Utilisateur", email, password = "motdepasse1", isAdmin = false, isVerified = true }) => {
    const user = new models.User({ name, email, password: await bcrypt.hash(password, 4), isAdmin, isVerified });
    await user.save();
    return user;
  };
  const cookieFor = (user) => `token=${jwt.sign({ _id: String(user._id), email: user.email }, process.env.SECRET_KEY)}`;

  return {
    base,
    models,
    mails,
    request,
    addUser,
    cookieFor,
    failMail: (value) => { state.failMail = value; },
    delayMail: (ms) => { state.mailDelay = ms; },
    // laisse le temps aux envois lancés « après la réponse » de se terminer
    settle: () => new Promise((resolve) => setTimeout(resolve, 60)),
    close: async () => {
      await new Promise((resolve) => server.close(resolve));
      Module._load = original;
      fs.rmSync(uploads, { recursive: true, force: true });
    },
  };
};
