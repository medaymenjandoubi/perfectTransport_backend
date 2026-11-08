// Administration des devis et des messages : accès, statuts, filtres, suppression, export CSV.
// Lancer : npm test (serveur Express réel, modèles et emails simulés en mémoire : voir tests/helpers/harness.js)
const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const { startApp } = require("./helpers/harness");

let h, admin, adminCookie, userCookie;
const oid = () => new mongoose.Types.ObjectId();

// lecture d'un CSV « ; » avec guillemets : retourne un tableau de lignes (tableaux de cellules)
const parseCsv = (text) => {
  const rows = [];
  let row = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ";") { row.push(cell); cell = ""; }
    else if (c === "\r" && text[i + 1] === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; i++; }
    else cell += c;
  }
  return rows;
};

const legacyDevis = (over = {}) => ({
  _id: oid(), firstName: "Jean", lastName: "Dupont", email: "jean@exemple.fr", serviceType: "transport",
  startAddress: "1 rue A", endAddress: "2 rue B", consent: true, createdAt: new Date("2026-03-01T10:00:00Z"), ...over,
}); // pas de champ status : ancien document
const legacyMessage = (over = {}) => ({
  _id: oid(), name: "Paul", lastName: "Martin", email: "paul@exemple.fr", phone: "0612345678", serviceType: "Transport",
  subject: "Question", description: "Bonjour", consent: true, createdAt: new Date("2026-03-02T10:00:00Z"), ...over,
});

test.before(async () => {
  h = await startApp({ limits: false });
  admin = await h.addUser({ email: "admin@exemple.fr", isAdmin: true });
  const user = await h.addUser({ email: "client@exemple.fr" });
  adminCookie = h.cookieFor(admin);
  userCookie = h.cookieFor(user);
});
test.after(() => h.close());
test.beforeEach(() => {
  h.models.Devis.docs.length = 0;
  h.models.Message.docs.length = 0;
  h.mails.length = 0;
});

test("accès : sans connexion 401, compte non administrateur 403, pour toutes les routes d'administration", async () => {
  const id = String(oid());
  const routes = [
    ["GET", "/devis"], ["GET", "/devis/summary"], ["GET", "/devis/export"], ["PATCH", `/devis/${id}/status`, { status: "traite" }], ["DELETE", `/devis/${id}`],
    ["GET", "/messages"], ["GET", "/messages/summary"], ["PATCH", `/messages/${id}/status`, { status: "lu" }], ["DELETE", `/messages/${id}`],
  ];
  for (const [method, url, body] of routes) {
    const anonymous = await h.request(method, url, { body });
    assert.equal(anonymous.status, 401, `${method} ${url} sans connexion`);
    const client = await h.request(method, url, { body, cookie: userCookie });
    assert.equal(client.status, 403, `${method} ${url} compte client`);
    assert.equal(client.json.message, "Accès réservé aux administrateurs");
  }
});

test("anciens documents sans statut : comptés et listés comme « nouveau »", async () => {
  h.models.Devis.docs.push(legacyDevis(), legacyDevis({ status: "en_cours" }), legacyDevis({ status: "traite" }), legacyDevis({ status: "nouveau" }));

  const summary = await h.request("GET", "/devis/summary", { cookie: adminCookie });
  assert.equal(summary.status, 200);
  assert.deepEqual(summary.json, { counts: { nouveau: 2, en_cours: 1, traite: 1 }, total: 4 });

  const news = await h.request("GET", "/devis?status=nouveau", { cookie: adminCookie });
  assert.equal(news.headers.get("x-total-count"), "2");
  assert.ok(news.json.every((d) => d.status === "nouveau"), "le statut par défaut est renvoyé pour les anciens documents");

  const all = await h.request("GET", "/devis", { cookie: adminCookie });
  assert.equal(all.headers.get("x-total-count"), "4");
  assert.equal((await h.request("GET", "/devis?status=tous", { cookie: adminCookie })).headers.get("x-total-count"), "4");
  assert.equal((await h.request("GET", "/devis?status=en_cours", { cookie: adminCookie })).headers.get("x-total-count"), "1");
  assert.equal((await h.request("GET", "/devis?status=traite", { cookie: adminCookie })).headers.get("x-total-count"), "1");

  h.models.Message.docs.push(legacyMessage(), legacyMessage({ status: "lu" }), legacyMessage({ status: "traite" }));
  const messages = await h.request("GET", "/messages/summary", { cookie: adminCookie });
  assert.deepEqual(messages.json, { counts: { nouveau: 1, lu: 1, traite: 1 }, total: 3 });
});

test("filtre par statut : statut inconnu refusé, combinaison avec la recherche", async () => {
  h.models.Devis.docs.push(legacyDevis({ lastName: "Durand" }), legacyDevis({ lastName: "Durand", status: "traite" }), legacyDevis({ lastName: "Autre" }));

  const bad = await h.request("GET", "/devis?status=archive", { cookie: adminCookie });
  assert.equal(bad.status, 400);
  assert.equal(bad.json.message, "Statut inconnu");
  assert.equal((await h.request("GET", "/messages?status=en_cours", { cookie: adminCookie })).status, 400, "en_cours n'existe pas pour les messages");

  const both = await h.request("GET", "/devis?status=nouveau&search=durand", { cookie: adminCookie });
  assert.equal(both.json.length, 1);
  assert.equal(both.json[0].lastName, "Durand");
  assert.equal(both.json[0].status, "nouveau");
});

test("changement de statut : devis (nouveau / en cours / traité) et messages (nouveau / lu / traité)", async () => {
  const d = legacyDevis();
  const m = legacyMessage();
  h.models.Devis.docs.push(d);
  h.models.Message.docs.push(m);

  let r = await h.request("PATCH", `/devis/${d._id}/status`, { cookie: adminCookie, body: { status: "en_cours" } });
  assert.equal(r.status, 200);
  assert.equal(r.json.status, "en_cours");
  assert.equal(h.models.Devis.docs[0].status, "en_cours");
  r = await h.request("PATCH", `/devis/${d._id}/status`, { cookie: adminCookie, body: { status: "traite" } });
  assert.equal(r.json.status, "traite");

  for (const body of [{ status: "lu" }, { status: "archive" }, { status: "" }, { status: ["traite"] }, { status: { $ne: 1 } }, {}]) {
    r = await h.request("PATCH", `/devis/${d._id}/status`, { cookie: adminCookie, body });
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.equal(r.json.message, "Statut invalide");
  }
  assert.equal(h.models.Devis.docs[0].status, "traite", "les refus ne modifient rien");

  r = await h.request("PATCH", `/messages/${m._id}/status`, { cookie: adminCookie, body: { status: "lu" } });
  assert.equal(r.status, 200);
  assert.equal(r.json.status, "lu");
  r = await h.request("PATCH", `/messages/${m._id}/status`, { cookie: adminCookie, body: { status: "en_cours" } });
  assert.equal(r.status, 400, "en_cours n'existe pas pour les messages");

  r = await h.request("PATCH", `/devis/${oid()}/status`, { cookie: adminCookie, body: { status: "traite" } });
  assert.equal(r.status, 404);
  assert.equal(r.json.message, "Demande de devis introuvable");
  r = await h.request("PATCH", `/messages/${oid()}/status`, { cookie: adminCookie, body: { status: "lu" } });
  assert.equal(r.json.message, "Message introuvable");
  for (const bad of ["abc", "123", "zzzzzzzzzzzzzzzzzzzzzzzz", "%20"]) {
    r = await h.request("PATCH", `/devis/${bad}/status`, { cookie: adminCookie, body: { status: "traite" } });
    assert.equal(r.status, 400, bad);
    assert.equal(r.json.message, "Identifiant invalide");
  }
});

test("suppression : devis et messages, puis 404 ; identifiant invalide refusé", async () => {
  const d = legacyDevis();
  const m = legacyMessage();
  h.models.Devis.docs.push(d, legacyDevis());
  h.models.Message.docs.push(m);

  let r = await h.request("DELETE", `/devis/${d._id}`, { cookie: adminCookie });
  assert.equal(r.status, 200);
  assert.equal(r.json.message, "La demande de devis a été supprimée");
  assert.equal(h.models.Devis.docs.length, 1);
  assert.equal((await h.request("DELETE", `/devis/${d._id}`, { cookie: adminCookie })).status, 404);

  r = await h.request("DELETE", `/messages/${m._id}`, { cookie: adminCookie });
  assert.equal(r.json.message, "Le message a été supprimé");
  assert.equal(h.models.Message.docs.length, 0);
  assert.equal((await h.request("DELETE", "/messages/pas-un-id", { cookie: adminCookie })).status, 400);
});

test("création d'un devis : le visiteur ne peut pas choisir le statut ni ajouter de champ ; validations", async () => {
  const valid = { serviceType: "transport", firstName: "Anne", lastName: "Lefèvre", email: "anne@exemple.fr", phone: "06 12 34 56 78", startAddress: "A", endAddress: "B", consent: true };

  let r = await h.request("POST", "/devis/sendDevis", { body: { ...valid, status: "traite", isAdmin: true, _id: "x", createdAt: "2000-01-01" } });
  assert.equal(r.status, 201);
  const saved = h.models.Devis.docs[0];
  assert.equal(saved.status, "nouveau");
  assert.equal(saved.isAdmin, undefined);
  assert.notEqual(String(saved.createdAt).slice(0, 4), "2000");

  const refused = [
    [{ ...valid, serviceType: "autre" }, "Type de service inconnu"],
    [{ ...valid, email: "pas-un-email" }, "Adresse email invalide"],
    [{ ...valid, firstName: { $ne: 1 } }, "Champs invalides"],
    [{ ...valid, message: "x".repeat(5001) }, "Un des champs est trop long"],
    [{ ...valid, totalWeight: "12" }, "Valeur numérique invalide"],
    [{ ...valid, totalWeight: -3 }, "Valeur numérique invalide"],
    [{ ...valid, deliveryDate: "pas une date" }, "Date invalide"],
    [{ ...valid, consent: false }, "Le consentement au traitement de vos données est obligatoire"],
    [{ ...valid, phone: undefined }, "Le numéro de téléphone est obligatoire"],
    [{ ...valid, phone: "   " }, "Le numéro de téléphone est obligatoire"],
    [{ ...valid, phone: "1234567" }, "Numéro de téléphone invalide"],
    [{ ...valid, phone: "06 12 ab 56 78" }, "Numéro de téléphone invalide"],
    [{ ...valid, phone: "+33+612345678" }, "Numéro de téléphone invalide"],
    [{ ...valid, phone: "0".repeat(16) }, "Numéro de téléphone invalide"],
    [{ ...valid, phone: 612345678 }, "Numéro de téléphone invalide"],
    [{ ...valid, phone: { $ne: "" } }, "Numéro de téléphone invalide"],
    [{ ...valid, startAddress: "" }, "Champs obligatoires pour le transport manquants"],
  ];
  for (const [body, error] of refused) {
    r = await h.request("POST", "/devis/sendDevis", { body });
    assert.equal(r.status, 400, error);
    assert.equal(r.json.error, error);
  }
  assert.equal(h.models.Devis.docs.length, 1, "aucun devis refusé n'est enregistré");

  // numéros français et internationaux acceptés, tolérants sur les espaces, points, tirets, parenthèses et le « + » ; espaces compactés
  const accepted = { "06 12 34 56 78": "06 12 34 56 78", "0612345678": "0612345678", "  06   12 34 56 78 ": "06 12 34 56 78", "+33 6 12 34 56 78": "+33 6 12 34 56 78", "+33 (0)6.12.34.56.78": "+33 (0)6.12.34.56.78", "0033 6 12 34 56 78": "0033 6 12 34 56 78", "+1 202-555-0143": "+1 202-555-0143" };
  for (const [typed, stored] of Object.entries(accepted)) {
    r = await h.request("POST", "/devis/sendDevis", { body: { ...valid, phone: typed } });
    assert.equal(r.status, 201, typed);
    assert.equal(h.models.Devis.docs.at(-1).phone, stored, typed);
  }
  h.models.Devis.docs.length = 1;

  r = await h.request("POST", "/messages/send", { body: { name: "Zoé", lastName: "Petit", email: "zoe@exemple.fr", phone: "0600000000", serviceType: "Autre", subject: "Hello", description: "Test", consent: true, status: "traite" } });
  assert.equal(r.status, 201);
  assert.equal(h.models.Message.docs[0].status, "nouveau");
});

test("export CSV : en-têtes HTTP, BOM UTF-8, séparateur « ; », nombres et dates lisibles", async () => {
  h.models.Devis.docs.push(
    legacyDevis({ firstName: "Éloïse", lastName: "Garçon", phone: "+33 6 12 34 56 78", serviceType: "demenagement", workers: 2, trucks: 1, totalWeight: 12.5, message: "Ligne 1\nLigne 2 ; avec \"guillemets\"", status: "en_cours" })
  );
  const r = await h.request("GET", "/devis/export", { cookie: adminCookie });
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-type"), /^text\/csv; charset=utf-8/);
  assert.match(r.headers.get("content-disposition"), /^attachment; filename="devis-\d{4}-\d{2}-\d{2}\.csv"$/);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.deepEqual([...r.bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf], "BOM UTF-8 en tête (Excel)");
  assert.ok(r.text.includes("\r\n"));

  const rows = parseCsv(r.text.slice(1));
  assert.equal(rows.length, 2);
  assert.equal(rows[0][0], "Reçu le");
  assert.equal(rows[0].length, 21);
  const line = Object.fromEntries(rows[0].map((header, i) => [header, rows[1][i]]));
  assert.equal(line["Reçu le"], "01/03/2026 11:00", "heure de Paris");
  assert.equal(line["Statut"], "En cours");
  assert.equal(line["Service"], "Déménagement");
  assert.equal(line["Prénom"], "Éloïse");
  // un numéro international commence par « + » : comme toute cellule de texte commençant par + - = @, il reçoit l'apostrophe de protection
  assert.equal(line["Téléphone"], "'+33 6 12 34 56 78");
  assert.equal(line["Déménageurs"], "2");
  assert.equal(line["Poids total (kg)"], "12.5");
  assert.equal(line["Message"], "Ligne 1\nLigne 2 ; avec \"guillemets\"");
  assert.equal(line["Consentement RGPD"], "Oui");
});

test("export CSV : cellules piégées (=, +, -, @, tabulation) neutralisées, nombres négatifs conservés", async () => {
  const traps = ['=HYPERLINK("http://evil.example","clic")', "+33 1 23", "-2+3", "@SUM(A1:A9)", "\t=1+1", "\r=1+1", "=cmd|' /C calc'!A0"];
  h.models.Devis.docs.push(...traps.map((t, i) => legacyDevis({ lastName: t, message: t, startAddress: t, firstName: `Test${i}` })));
  h.models.Devis.docs.push(legacyDevis({ firstName: "Négatif", fragileItems: -4 }));

  const r = await h.request("GET", "/devis/export?sort=asc", { cookie: adminCookie });
  const rows = parseCsv(r.text.slice(1));
  const header = rows[0];
  const col = (name) => header.indexOf(name);

  for (const row of rows.slice(1).filter((x) => x[col("Prénom")].startsWith("Test"))) {
    for (const name of ["Nom", "Message", "Adresse de départ"]) {
      const cell = row[col(name)];
      assert.ok(cell.startsWith("'"), `${name} doit commencer par une apostrophe : ${JSON.stringify(cell)}`);
      assert.ok(!/^[=+\-@\t\r]/.test(cell), `${name} ne commence plus par un caractère de formule : ${JSON.stringify(cell)}`);
    }
  }
  const first = rows.find((x) => x[col("Prénom")] === "Test0");
  assert.equal(first[col("Nom")], "'=HYPERLINK(\"http://evil.example\",\"clic\")", "le contenu d'origine est conservé après l'apostrophe");
  assert.match(r.text, /"'=HYPERLINK\(""http:\/\/evil\.example"",""clic""\)"/, "guillemets doublés dans le fichier");

  // un nombre (champ numérique) n'est pas touché
  const negative = rows.find((x) => x[col("Prénom")] === "Négatif");
  assert.equal(negative[col("Objets fragiles")], "-4");

  // aucune ligne du fichier ne contient de cellule non protégée : on relit toutes les cellules texte
  for (const row of rows.slice(1)) {
    row.forEach((cell, i) => {
      if (header[i] === "Objets fragiles") return;
      assert.ok(!/^[=+\-@\t\r]/.test(cell), `cellule dangereuse (${header[i]}) : ${JSON.stringify(cell)}`);
    });
  }
});

test("export CSV : seulement les devis filtrés (statut, recherche), tous les résultats et pas une seule page", async () => {
  for (let i = 0; i < 30; i++) h.models.Devis.docs.push(legacyDevis({ firstName: `N${i}`, lastName: i % 2 ? "Pair" : "Impair", status: i < 12 ? "traite" : undefined }));

  let rows = parseCsv((await h.request("GET", "/devis/export", { cookie: adminCookie })).text.slice(1));
  assert.equal(rows.length, 31, "30 devis + en-tête, malgré la pagination à 10 de la liste");

  rows = parseCsv((await h.request("GET", "/devis/export?status=traite", { cookie: adminCookie })).text.slice(1));
  assert.equal(rows.length, 13);
  assert.ok(rows.slice(1).every((x) => x[1] === "Traité"));

  rows = parseCsv((await h.request("GET", "/devis/export?status=nouveau&search=impair", { cookie: adminCookie })).text.slice(1));
  assert.ok(rows.length > 1 && rows.slice(1).every((x) => x[1] === "Nouveau" && /impair/i.test(x[4])));

  const bad = await h.request("GET", "/devis/export?status=archive", { cookie: adminCookie });
  assert.equal(bad.status, 400);
});

test("anciens devis sans téléphone : listés, exportés (cellule vide) et lisibles", async () => {
  h.models.Devis.docs.push(legacyDevis(), legacyDevis({ phone: "06 12 34 56 78", firstName: "Avec" }));
  const list = await h.request("GET", "/devis", { cookie: adminCookie });
  assert.equal(list.status, 200);
  assert.equal(list.json.length, 2);
  assert.ok(list.json.some((d) => d.phone === undefined) && list.json.some((d) => d.phone === "06 12 34 56 78"));
  const rows = parseCsv((await h.request("GET", "/devis/export?sort=asc", { cookie: adminCookie })).text.slice(1));
  const col = rows[0].indexOf("Téléphone");
  assert.deepEqual(rows.slice(1).map((r) => r[col]).sort(), ["", "06 12 34 56 78"]);
});
