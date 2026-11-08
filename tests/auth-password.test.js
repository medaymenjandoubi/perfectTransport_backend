// Règle de mot de passe (inscription et réinitialisation) et durée du code OTP.
// Lancer : npm test   (Node 18 ou plus ; aucune base de données : les modèles et l'envoi d'email sont simulés en mémoire)
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const Module = require("module");
const mongoose = require("mongoose");

process.env.SECRET_KEY = "test-secret";
process.env.LOGIN_TOKEN_EXPIRATION = "1h";
process.env.COOKIE_EXPIRATION_DAYS = "1";
process.env.ORIGIN = "http://localhost:3000";
process.env.PASSWORD_RESET_EXPIRATION_TIME = "900000";
process.env.OTP_EXPIRATION_TIME = "120000";

// ---- horloge décalable (pour faire expirer un lien)
const RealDate = Date;
let offset = 0;
global.Date = class extends RealDate {
  constructor(...args) {
    if (args.length) super(...args);
    else super(RealDate.now() + offset);
  }
  static now() {
    return RealDate.now() + offset;
  }
};

// ---- modèles simulés
const oid = () => new mongoose.Types.ObjectId();
const same = (a, b) => String(a) === String(b);
const users = [];
const tokens = [];
const otps = [];
const mails = [];

class User {
  constructor(data) {
    Object.assign(this, { _id: oid(), isVerified: false, isAdmin: false }, data);
  }
  async save() {
    users.push(this);
  }
  static async findOne(q) {
    return users.find((u) => u.email === q.email) || null;
  }
  static async findById(id) {
    return users.find((u) => same(u._id, id)) || null;
  }
  static async findByIdAndUpdate(id, update) {
    const user = users.find((u) => same(u._id, id));
    Object.assign(user, update);
    return user;
  }
}
class PasswordResetToken {
  constructor(data) {
    Object.assign(this, data, { _id: oid() });
  }
  async save() {
    tokens.push(this);
  }
  static async deleteMany(q) {
    for (let i = tokens.length - 1; i >= 0; i--) if (same(tokens[i].user, q.user)) tokens.splice(i, 1);
  }
  static async findOne(q) {
    return tokens.find((t) => same(t.user, q.user)) || null;
  }
  static async findByIdAndDelete(id) {
    const i = tokens.findIndex((t) => same(t._id, id));
    return i >= 0 ? tokens.splice(i, 1)[0] : null;
  }
  static async findOneAndDelete(q) {
    return PasswordResetToken.findByIdAndDelete(q._id);
  }
}
class OTP {
  constructor(data) {
    Object.assign(this, data, { _id: oid() });
  }
  async save() {
    otps.push(this);
  }
  static async deleteMany(q) {
    for (let i = otps.length - 1; i >= 0; i--) if (same(otps[i].user, q.user)) otps.splice(i, 1);
  }
}

const stubs = {
  "/models/User": User,
  "/models/PasswordResetToken": PasswordResetToken,
  "/models/OTP": OTP,
  "/utils/Emails": { sendMail: async (to, subject, body) => mails.push({ to, subject, body }) },
};
const originalLoad = Module._load;
Module._load = function (request, parent, ...rest) {
  if (request.startsWith(".")) {
    const resolved = path.resolve(path.dirname(parent.filename), request).split(path.sep).join("/");
    for (const [suffix, stub] of Object.entries(stubs)) if (resolved.endsWith(suffix)) return stub;
  }
  return originalLoad.call(this, request, parent, ...rest);
};

const auth = require("../controllers/Auth");
const { passwordError, PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH } = require("../utils/PasswordPolicy");
const { formatDuration } = require("../utils/Durations");

const call = async (handler, body) => {
  const out = { cookies: [] };
  const res = {
    status(code) {
      out.status = code;
      return this;
    },
    json(payload) {
      out.body = payload;
      return this;
    },
    cookie(name) {
      out.cookies.push(name);
      return this;
    },
  };
  await handler({ body }, res);
  return out;
};

const GOOD = "unmotdepasse";

test("la règle : 8 caractères au minimum, 72 au maximum", () => {
  assert.equal(PASSWORD_MIN_LENGTH, 8);
  assert.equal(PASSWORD_MAX_LENGTH, 72);
  assert.equal(passwordError("a".repeat(8)), null);
  assert.equal(passwordError("a".repeat(72)), null);
  assert.equal(passwordError("a".repeat(7)), "Le mot de passe doit contenir au moins 8 caractères");
  assert.equal(passwordError("a".repeat(73)), "Le mot de passe ne doit pas dépasser 72 caractères");
  for (const bad of [undefined, null, "", 12345678, ["abcdefgh"], { $ne: null }]) {
    assert.equal(passwordError(bad), "Veuillez saisir un mot de passe", JSON.stringify(bad));
  }
  // aucune autre exigence (majuscule, chiffre, symbole) : le front n'en demande pas non plus
  assert.equal(passwordError("aaaaaaaa"), null);
  assert.equal(passwordError("        "), null);
});

test("inscription : mot de passe trop court, trop long ou absent refusés (400, en français, aucun compte créé)", async () => {
  const before = users.length;
  for (const [password, message] of [
    ["court", "Le mot de passe doit contenir au moins 8 caractères"],
    ["a".repeat(73), "Le mot de passe ne doit pas dépasser 72 caractères"],
    [undefined, "Veuillez saisir un mot de passe"],
    [{ $ne: null }, "Veuillez saisir un mot de passe"],
  ]) {
    const r = await call(auth.signup, { name: "Jean", email: "jean@exemple.fr", password, termsAccepted: true });
    assert.equal(r.status, 400, String(password));
    assert.equal(r.body.message, message);
    assert.equal(r.cookies.length, 0, "aucun cookie de session");
  }
  assert.equal(users.length, before);
});

test("inscription : 8 caractères sont acceptés (compte créé, mot de passe haché, cookie posé)", async () => {
  const r = await call(auth.signup, { name: "Jean", email: "jean@exemple.fr", password: "a".repeat(8), termsAccepted: true });
  assert.equal(r.status, 201);
  assert.deepEqual(r.cookies, ["token"]);
  assert.equal(users.length, 1);
  assert.notEqual(users[0].password, "a".repeat(8));
  assert.match(users[0].password, /^\$2[aby]\$/);
});

test("réinitialisation : règle de mot de passe, ordre des contrôles et lien conservé après un refus", async () => {
  const user = users[0];
  const request = async () => {
    await call(auth.forgotPassword, { email: user.email });
    const link = /\/reset-password\/([^/]+)\/([0-9a-f]+)"/.exec(mails.at(-1).body);
    return { userId: link[1], token: link[2] };
  };
  const reset = (link, password) => call(auth.resetPassword, { ...link, password });

  const link = await request();

  // lien valide, mot de passe refusé : 400 + code invalid_password, le lien reste utilisable
  for (const [password, message] of [
    ["court", "Le mot de passe doit contenir au moins 8 caractères"],
    ["a".repeat(73), "Le mot de passe ne doit pas dépasser 72 caractères"],
    [undefined, "Veuillez saisir un mot de passe"],
  ]) {
    const r = await reset(link, password);
    assert.equal(r.status, 400);
    assert.equal(r.body.message, message);
    assert.equal(r.body.code, "invalid_password");
  }
  assert.equal(tokens.length, 1, "le lien n'a pas été consommé");

  // lien invalide : même avec un mauvais mot de passe, c'est le lien qui est signalé (aucune information sur le mot de passe)
  let r = await reset({ ...link, token: "0".repeat(64) }, "court");
  assert.equal(r.status, 400);
  assert.equal(r.body.code, "invalid_link");
  assert.equal(r.body.message, "Lien invalide ou déjà utilisé");

  // un bon mot de passe fonctionne avec le même lien
  const hashBefore = user.password;
  r = await reset(link, "nouveaumdp1");
  assert.equal(r.status, 200);
  assert.notEqual(user.password, hashBefore);
  assert.equal(tokens.length, 0);

  // lien déjà utilisé
  r = await reset(link, "nouveaumdp1");
  assert.equal(r.status, 400);
  assert.equal(r.body.code, "invalid_link");

  // lien expiré : 410 + code link_expired, même avec un mot de passe refusé
  const second = await request();
  offset = 16 * 60000;
  r = await reset(second, "court");
  assert.equal(r.status, 410);
  assert.equal(r.body.code, "link_expired");
  assert.equal(r.body.message, "Lien expiré, redemandez une réinitialisation");
  offset = 0;
});

test("code de vérification : la durée de validité réelle est renvoyée au front et écrite dans l'email", async () => {
  const user = users[0];
  const r = await call(auth.resendOtp, { user: String(user._id) });
  assert.equal(r.status, 201);
  assert.equal(r.body.message, "Code de vérification envoyé");
  assert.equal(r.body.expiresInSeconds, 120);
  assert.match(mails.at(-1).body, /valable 2 minutes/);
  const ttl = otps[0].expiresAt - RealDate.now();
  assert.ok(ttl > 119000 && ttl <= 120000, `expiration ≈ 2 min (${ttl} ms)`);

  // la durée suit OTP_EXPIRATION_TIME
  process.env.OTP_EXPIRATION_TIME = "90000";
  const r2 = await call(auth.resendOtp, { user: String(user._id) });
  assert.equal(r2.body.expiresInSeconds, 90);
  assert.match(mails.at(-1).body, /valable 90 secondes/);

  // variable absente ou invalide : valeur par défaut de .env.example, jamais NaN
  delete process.env.OTP_EXPIRATION_TIME;
  const r3 = await call(auth.resendOtp, { user: String(user._id) });
  assert.equal(r3.body.expiresInSeconds, 120);
  assert.ok(Number.isFinite(otps.at(-1).expiresAt));
  process.env.OTP_EXPIRATION_TIME = "120000";
});

test("durées affichées en français", () => {
  assert.equal(formatDuration(60000), "1 minute");
  assert.equal(formatDuration(120000), "2 minutes");
  assert.equal(formatDuration(900000), "15 minutes");
  assert.equal(formatDuration(90000), "90 secondes");
  assert.equal(formatDuration(1000), "1 seconde");
});
