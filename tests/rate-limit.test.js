// Limiteurs de /auth : routes sensibles limitées par IP réelle (derrière nginx : PRODUCTION=true => trust proxy), check-auth et logout libres.
const test = require("node:test");
const assert = require("node:assert/strict");
const { startApp } = require("./helpers/harness");

let h;
test.before(async () => {
  h = await startApp({ production: true, limits: true });
  await h.addUser({ email: "client@exemple.fr", password: "motdepasse1" });
});
test.after(() => h.close());

// nginx ajoute l'adresse réelle du client à la fin de X-Forwarded-For ($proxy_add_x_forwarded_for)
const from = (ip, spoof = "") => ({ "X-Forwarded-For": spoof ? `${spoof}, ${ip}` : ip });
const login = (ip, password, spoof) => h.request("POST", "/auth/login", { body: { email: "client@exemple.fr", password }, headers: from(ip, spoof) });

test("trust proxy : les compteurs sont par IP réelle, et un en-tête X-Forwarded-For inventé ne contourne pas la limite", async () => {
  // 10 échecs depuis la même IP réelle, en changeant à chaque fois l'adresse inventée placée devant
  for (let i = 0; i < 10; i++) {
    const r = await login("10.0.0.1", "mauvais", `203.0.113.${i}`);
    assert.equal(r.status, 404, `échec ${i + 1}`);
  }
  const blocked = await login("10.0.0.1", "mauvais", "198.51.100.77");
  assert.equal(blocked.status, 429, "11e échec bloqué malgré une adresse inventée différente");
  assert.equal(blocked.json.message, "Trop de tentatives, réessayez dans quelques minutes");
  assert.ok(blocked.headers.get("retry-after") || blocked.headers.get("ratelimit"), "en-têtes de limite standard présents");

  // un autre visiteur (autre IP réelle) n'est pas affecté
  assert.equal((await login("10.0.0.2", "mauvais")).status, 404);
  // et la bonne IP bloquée l'est aussi pour un mot de passe correct (le compteur compte les échecs passés)
  assert.equal((await login("10.0.0.1", "motdepasse1")).status, 429);
});

test("connexion : seuls les échecs comptent, un visiteur qui se connecte normalement n'est jamais bloqué", async () => {
  for (let i = 0; i < 25; i++) {
    const r = await login("10.0.0.3", "motdepasse1");
    assert.equal(r.status, 200, `connexion ${i + 1}`);
  }
});

test("check-auth et logout n'ont pas de limiteur (appelés à chaque page)", async () => {
  for (let i = 0; i < 60; i++) {
    const a = await h.request("GET", "/auth/check-auth", { headers: from("10.0.0.4") });
    assert.equal(a.status, 200, "visiteur sans session : 200 et null, pas de 401");
    assert.equal(a.json, null);
    const b = await h.request("GET", "/auth/logout", { headers: from("10.0.0.4") });
    assert.equal(b.status, 200);
  }
  // l'IP qui a beaucoup appelé check-auth peut toujours se connecter
  assert.equal((await login("10.0.0.4", "motdepasse1")).status, 200);
});

test("routes qui envoient un email (mot de passe oublié, nouveau code) : 5 demandes par 15 minutes et par IP", async () => {
  for (let i = 0; i < 5; i++) {
    const r = await h.request("POST", "/auth/forgot-password", { body: { email: "client@exemple.fr" }, headers: from("10.0.0.5") });
    assert.equal(r.status, 200, `demande ${i + 1}`);
  }
  const sixth = await h.request("POST", "/auth/forgot-password", { body: { email: "client@exemple.fr" }, headers: from("10.0.0.5") });
  assert.equal(sixth.status, 429);
  assert.equal(sixth.json.message, "Trop de tentatives, réessayez dans quelques minutes");
  assert.equal((await h.request("POST", "/auth/forgot-password", { body: { email: "client@exemple.fr" }, headers: from("10.0.0.6") })).status, 200, "autre IP libre");

  const userId = String(h.models.User.docs[0]._id);
  for (let i = 0; i < 5; i++) {
    assert.equal((await h.request("POST", "/auth/resend-otp", { body: { user: userId }, headers: from("10.0.0.5") })).status, 201, `code ${i + 1}`);
  }
  assert.equal((await h.request("POST", "/auth/resend-otp", { body: { user: userId }, headers: from("10.0.0.5") })).status, 429);
  // chaque route a son propre compteur : le blocage de l'une ne bloque pas les autres
  assert.equal((await login("10.0.0.5", "motdepasse1")).status, 200);
});

test("inscription, vérification du code et réinitialisation : limitées par IP", async () => {
  const signup = (n) => h.request("POST", "/auth/signup", { body: { name: "X", email: `n${n}@exemple.fr`, password: "motdepasse1", termsAccepted: true }, headers: from("10.0.0.7") });
  for (let i = 0; i < 10; i++) assert.equal((await signup(i)).status, 201, `inscription ${i + 1}`);
  assert.equal((await signup(10)).status, 429);

  const userId = String(h.models.User.docs[0]._id);
  const verify = () => h.request("POST", "/auth/verify-otp", { body: { userId, otp: "0000" }, headers: from("10.0.0.8") });
  for (let i = 0; i < 10; i++) assert.notEqual((await verify()).status, 429, `essai ${i + 1}`);
  assert.equal((await verify()).status, 429, "11e code refusé depuis la même IP");

  const reset = () => h.request("POST", "/auth/reset-password", { body: { userId, token: "x".repeat(64), password: "motdepasse1" }, headers: from("10.0.0.9") });
  for (let i = 0; i < 10; i++) assert.equal((await reset()).status, 400, `essai ${i + 1}`);
  assert.equal((await reset()).status, 429);
});

test("changement de mot de passe et suppression de compte : 10 échecs par 15 minutes et par IP", async () => {
  const user = h.models.User.docs.find((u) => u.email === "client@exemple.fr");
  const cookie = h.cookieFor(user);
  const attempt = () => h.request("PATCH", "/users/me/password", { body: { currentPassword: "faux", newPassword: "nouveaumdp2" }, cookie, headers: from("10.0.0.10") });
  for (let i = 0; i < 10; i++) assert.equal((await attempt()).status, 400);
  assert.equal((await attempt()).status, 429);
  const del = await h.request("DELETE", "/users/me", { body: { password: "faux" }, cookie, headers: from("10.0.0.10") });
  assert.equal(del.status, 429, "le compteur est commun aux deux actions sensibles du compte");
});
