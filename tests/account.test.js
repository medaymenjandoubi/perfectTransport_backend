// Compte utilisateur : consentement à l'inscription, changement de mot de passe, suppression du compte, code de vérification.
const test = require("node:test");
const assert = require("node:assert/strict");
const bcrypt = require("bcryptjs");
const mongoose = require("mongoose");
const { startApp } = require("./helpers/harness");
const { TERMS_VERSION } = require("../utils/Terms");
const { generateOTP } = require("../utils/GenerateOtp");

let h;
const oid = () => new mongoose.Types.ObjectId();

test.before(async () => { h = await startApp({ limits: false }); });
test.after(() => h.close());
test.beforeEach(() => {
  h.models.User.docs.length = 0;
  h.models.OTP.docs.length = 0;
  h.models.PasswordResetToken.docs.length = 0;
});

const signupBody = (over = {}) => ({ name: "Jeanne", email: "jeanne@exemple.fr", password: "unmotdepasse", termsAccepted: true, ...over });

test("inscription : l'acceptation des conditions est obligatoire côté serveur", async () => {
  for (const termsAccepted of [undefined, false, "true", 1, null, "oui"]) {
    const r = await h.request("POST", "/auth/signup", { body: signupBody({ termsAccepted }) });
    assert.equal(r.status, 400, String(termsAccepted));
    assert.equal(r.json.message, "Vous devez accepter les conditions générales d'utilisation et la politique de confidentialité");
  }
  assert.equal(h.models.User.docs.length, 0, "aucun compte créé sans acceptation");
});

test("inscription : date et version d'acceptation enregistrées (la version vient du serveur, pas du client)", async () => {
  const before = Date.now();
  const r = await h.request("POST", "/auth/signup", {
    body: signupBody({ termsVersion: "pirate", termsAcceptedAt: "2000-01-01", isAdmin: true, isVerified: true }),
  });
  assert.equal(r.status, 201);
  const user = h.models.User.docs[0];
  assert.equal(user.termsVersion, TERMS_VERSION);
  assert.ok(user.termsAcceptedAt instanceof Date);
  assert.ok(user.termsAcceptedAt.getTime() >= before && user.termsAcceptedAt.getTime() <= Date.now());
  assert.equal(user.isAdmin, false);
  assert.equal(user.isVerified, false);
  assert.equal(r.json.termsAcceptedAt, undefined, "la réponse ne contient que les champs publics");
  assert.match(TERMS_VERSION, /^\d{4}-\d{2}/);
});

test("code de vérification : 4 chiffres tirés au hasard (1000 à 9999)", () => {
  const seen = new Set();
  for (let i = 0; i < 2000; i++) {
    const code = generateOTP();
    assert.match(code, /^[1-9]\d{3}$/);
    seen.add(code);
  }
  assert.ok(seen.size > 1500, `${seen.size} codes différents sur 2000 tirages`);
});

test("mot de passe : changement avec vérification du mot de passe actuel", async () => {
  const user = await h.addUser({ email: "a@exemple.fr", password: "ancienmdp1" });
  const cookie = h.cookieFor(user);
  const change = (body, cookieHeader = cookie) => h.request("PATCH", "/users/me/password", { body, cookie: cookieHeader });

  assert.equal((await change({ currentPassword: "ancienmdp1", newPassword: "nouveaumdp2" }, null)).status, 401, "sans connexion");

  const wrong = await change({ currentPassword: "mauvais", newPassword: "nouveaumdp2" });
  assert.equal(wrong.status, 400);
  assert.equal(wrong.json.message, "Le mot de passe actuel est incorrect");
  for (const bad of [{ newPassword: "nouveaumdp2" }, { currentPassword: "", newPassword: "nouveaumdp2" }, { currentPassword: { $ne: "" }, newPassword: "nouveaumdp2" }, { currentPassword: ["ancienmdp1"], newPassword: "nouveaumdp2" }]) {
    const r = await change(bad);
    assert.equal(r.status, 400, JSON.stringify(bad));
    assert.equal(r.json.message, "Le mot de passe actuel est incorrect");
  }

  // même règle que l'inscription : 8 à 72 caractères
  for (const [newPassword, message] of [
    ["court", "Le mot de passe doit contenir au moins 8 caractères"],
    ["x".repeat(73), "Le mot de passe ne doit pas dépasser 72 caractères"],
    [undefined, "Veuillez saisir un mot de passe"],
    [{ $ne: 1 }, "Veuillez saisir un mot de passe"],
  ]) {
    const r = await change({ currentPassword: "ancienmdp1", newPassword });
    assert.equal(r.status, 400);
    assert.equal(r.json.message, message);
  }
  const same = await change({ currentPassword: "ancienmdp1", newPassword: "ancienmdp1" });
  assert.equal(same.status, 400);
  assert.equal(same.json.message, "Le nouveau mot de passe doit être différent de l'actuel");
  assert.ok(await bcrypt.compare("ancienmdp1", h.models.User.docs[0].password), "aucun refus ne modifie le mot de passe");

  const ok = await change({ currentPassword: "ancienmdp1", newPassword: "nouveaumdp2" });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.message, "Votre mot de passe a été modifié");
  const stored = h.models.User.docs[0].password;
  assert.notEqual(stored, "nouveaumdp2");
  assert.ok(await bcrypt.compare("nouveaumdp2", stored));

  // la connexion fonctionne avec le nouveau mot de passe et plus avec l'ancien
  assert.equal((await h.request("POST", "/auth/login", { body: { email: "a@exemple.fr", password: "nouveaumdp2" } })).status, 200);
  assert.equal((await h.request("POST", "/auth/login", { body: { email: "a@exemple.fr", password: "ancienmdp1" } })).status, 404);
});

test("suppression du compte : mot de passe exigé, compte et jetons supprimés, session fermée", async () => {
  const user = await h.addUser({ email: "a@exemple.fr", password: "ancienmdp1" });
  const other = await h.addUser({ email: "b@exemple.fr" });
  h.models.OTP.docs.push({ _id: oid(), user: user._id, otp: "x" }, { _id: oid(), user: other._id, otp: "y" });
  h.models.PasswordResetToken.docs.push({ _id: oid(), user: user._id, token: "x" }, { _id: oid(), user: other._id, token: "y" });
  const cookie = h.cookieFor(user);
  const remove = (body, c = cookie) => h.request("DELETE", "/users/me", { body, cookie: c });

  assert.equal((await remove({ password: "ancienmdp1" }, null)).status, 401);
  for (const body of [{}, { password: "" }, { password: "mauvais" }, { password: { $ne: "" } }, { password: ["ancienmdp1"] }]) {
    const r = await remove(body);
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.equal(r.json.message, "Le mot de passe est incorrect");
  }
  assert.equal(h.models.User.docs.length, 2, "rien n'est supprimé avec un mauvais mot de passe");

  const ok = await remove({ password: "ancienmdp1" });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.message, "Votre compte a été supprimé");
  assert.deepEqual(h.models.User.docs.map((u) => u.email), ["b@exemple.fr"]);
  assert.equal(h.models.OTP.docs.length, 1, "le code de vérification du compte est supprimé, pas celui des autres");
  assert.equal(String(h.models.OTP.docs[0].user), String(other._id));
  assert.equal(h.models.PasswordResetToken.docs.length, 1, "le lien de réinitialisation du compte est supprimé, pas celui des autres");
  assert.equal(String(h.models.PasswordResetToken.docs[0].user), String(other._id));
  const setCookie = ok.headers.get("set-cookie");
  assert.match(setCookie, /^token=;/, "cookie de session vidé");
  assert.match(setCookie, /Expires=Thu, 01 Jan 1970/);

  // l'ancien jeton ne donne plus rien : 401 propre (pas d'erreur serveur) et le cookie est retiré
  const check = await h.request("GET", "/auth/check-auth", { cookie });
  assert.equal(check.status, 401);
  assert.match(check.headers.get("set-cookie"), /^token=;/);
  assert.equal((await h.request("PATCH", "/users/me/password", { cookie, body: { currentPassword: "ancienmdp1", newPassword: "nouveaumdp2" } })).status, 401);
  assert.equal((await h.request("POST", "/auth/login", { body: { email: "a@exemple.fr", password: "ancienmdp1" } })).status, 404);
});

test("suppression du compte : le dernier administrateur est protégé", async () => {
  const first = await h.addUser({ email: "admin1@exemple.fr", password: "motdepasse1", isAdmin: true });
  const remove = (user) => h.request("DELETE", "/users/me", { body: { password: "motdepasse1" }, cookie: h.cookieFor(user) });

  const refused = await remove(first);
  assert.equal(refused.status, 409);
  assert.match(refused.json.message, /dernier compte administrateur/);
  assert.equal(h.models.User.docs.length, 1);
  assert.ok(!refused.headers.get("set-cookie"), "la session reste ouverte");

  // avec un second administrateur, le premier peut partir ; le second devient alors protégé
  const second = await h.addUser({ email: "admin2@exemple.fr", password: "motdepasse1", isAdmin: true });
  assert.equal((await remove(first)).status, 200);
  assert.equal((await remove(second)).status, 409);
  assert.deepEqual(h.models.User.docs.map((u) => u.email), ["admin2@exemple.fr"]);

  // un compte client n'est jamais concerné par cette règle
  const client = await h.addUser({ email: "client@exemple.fr", password: "motdepasse1" });
  assert.equal((await remove(client)).status, 200);
});

test("GET /users/:id : soi-même ou administrateur, réponses en français", async () => {
  const user = await h.addUser({ email: "a@exemple.fr" });
  const other = await h.addUser({ email: "b@exemple.fr" });
  const admin = await h.addUser({ email: "admin@exemple.fr", isAdmin: true });

  const self = await h.request("GET", `/users/${user._id}`, { cookie: h.cookieFor(user) });
  assert.equal(self.status, 200);
  assert.equal(self.json.email, "a@exemple.fr");
  assert.equal(self.json.password, undefined);
  assert.equal((await h.request("GET", `/users/${other._id}`, { cookie: h.cookieFor(user) })).status, 403);
  assert.equal((await h.request("GET", `/users/${other._id}`, { cookie: h.cookieFor(admin) })).status, 200);
  const unknown = await h.request("GET", `/users/${oid()}`, { cookie: h.cookieFor(admin) });
  assert.equal(unknown.status, 404);
  assert.equal(unknown.json.message, "Utilisateur introuvable");
  assert.equal((await h.request("GET", "/users/pas-un-id", { cookie: h.cookieFor(admin) })).status, 404);
});

test("check-auth : visiteur sans cookie = 200 null ; jeton invalide = 401 ; session valide = utilisateur", async () => {
  const anonymous = await h.request("GET", "/auth/check-auth");
  assert.equal(anonymous.status, 200);
  assert.equal(anonymous.json, null);

  const forged = await h.request("GET", "/auth/check-auth", { cookie: "token=pas-un-jeton" });
  assert.equal(forged.status, 401);

  const user = await h.addUser({ email: "session@exemple.fr" });
  const ok = await h.request("GET", "/auth/check-auth", { cookie: h.cookieFor(user) });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.email, "session@exemple.fr");
});

test("inscription : nom et email doivent être du texte, une seule adresse valide (pas d'objet, de liste ni de destinataires multiples)", async () => {
  const before = h.models.User.docs.length;
  const refused = [
    [{ email: { $ne: null } }, "Adresse email invalide"],
    [{ email: ["a@exemple.fr", "b@exemple.fr"] }, "Adresse email invalide"],
    [{ email: "a@exemple.fr, victime@exemple.fr" }, "Adresse email invalide"],
    [{ email: "a@exemple.fr;victime@exemple.fr" }, "Adresse email invalide"],
    [{ email: "Nom <a@exemple.fr>" }, "Adresse email invalide"],
    [{ email: "pas-un-email" }, "Adresse email invalide"],
    [{ email: `${"a".repeat(200)}@exemple.fr` }, "Adresse email invalide"],
    [{ name: { $gt: "" } }, "Veuillez saisir votre nom (100 caractères maximum)"],
    [{ name: "   " }, "Veuillez saisir votre nom (100 caractères maximum)"],
    [{ name: "x".repeat(101) }, "Veuillez saisir votre nom (100 caractères maximum)"],
  ];
  for (const [over, message] of refused) {
    const r = await h.request("POST", "/auth/signup", { body: signupBody({ email: "ok@exemple.fr", ...over }) });
    assert.equal(r.status, 400, JSON.stringify(over).slice(0, 60));
    assert.equal(r.json.message, message);
  }
  assert.equal(h.models.User.docs.length, before, "aucun compte créé");

  // les espaces autour sont retirés
  const ok = await h.request("POST", "/auth/signup", { body: signupBody({ name: "  Marie  ", email: "  marie@exemple.fr " }) });
  assert.equal(ok.status, 201);
  const user = h.models.User.docs.at(-1);
  assert.equal(user.email, "marie@exemple.fr");
  assert.equal(user.name, "Marie");
});
