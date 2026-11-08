// Notification par email du transporteur à chaque nouveau devis ou message de contact (envoi simulé : voir tests/helpers/harness.js).
const test = require("node:test");
const assert = require("node:assert/strict");
const { startApp } = require("./helpers/harness");

let h;
const devis = (over = {}) => ({
  serviceType: "transport", firstName: "Anne", lastName: "Lefèvre", email: "anne@exemple.fr", phone: "06 12 34 56 78",
  startAddress: "12 rue des Lilas, Paris", endAddress: "4 avenue Foch, Lyon", totalWeight: 120, message: "Merci de me rappeler", consent: true, ...over,
});
const message = (over = {}) => ({
  name: "Zoé", lastName: "Petit", email: "zoe@exemple.fr", phone: "0612345678", serviceType: "Débarras",
  subject: "Cave à vider", description: "Bonjour,\nje voudrais un devis.", consent: true, ...over,
});

// capture des erreurs journalisées (l'échec d'envoi doit seulement être journalisé)
const captureErrors = async (fn) => {
  const original = console.error;
  const logged = [];
  console.error = (...args) => logged.push(args.join(" "));
  try { await fn(); } finally { console.error = original; }
  return logged;
};

test.before(async () => { h = await startApp({ limits: false }); });
test.after(() => h.close());
test.beforeEach(() => {
  h.mails.length = 0;
  h.failMail(false);
  h.delayMail(0);
  h.models.Devis.docs.length = 0;
  h.models.Message.docs.length = 0;
  process.env.EMAIL = "envoi@exemple.fr";
  process.env.NOTIFY_EMAIL = "transporteur@exemple.fr";
});

test("devis : un email au transporteur, sujet clair, Reply-To = client, lien vers l'administration, rien en pièce jointe", async () => {
  const r = await h.request("POST", "/devis/sendDevis", { body: devis() });
  assert.equal(r.status, 201);
  await h.settle();

  assert.equal(h.mails.length, 1);
  const [mail] = h.mails;
  assert.equal(mail.to, "transporteur@exemple.fr");
  assert.equal(mail.subject, "Nouvelle demande de devis : Transport et livraison — Anne Lefèvre");
  assert.equal(mail.replyTo, "anne@exemple.fr");
  assert.equal(mail.attachments, undefined);
  for (const text of ["Anne Lefèvre", "anne@exemple.fr", "Téléphone", "06 12 34 56 78", "12 rue des Lilas, Paris", "4 avenue Foch, Lyon", "120", "Merci de me rappeler"]) {
    assert.ok(mail.html.includes(text), `le HTML contient « ${text} »`);
    assert.ok(mail.text.includes(text), `la version texte contient « ${text} »`);
  }
  assert.ok(mail.html.includes('href="http://localhost:3000/admin/dashboard"'), "lien : première origine de ORIGIN");
  assert.ok(mail.text.includes("http://localhost:3000/admin/dashboard"));
  assert.ok(!mail.html.includes("Déménageurs"), "les champs vides ne sont pas listés");
});

test("message de contact : sujet, contenu, téléphone et Reply-To", async () => {
  const r = await h.request("POST", "/messages/send", { body: message() });
  assert.equal(r.status, 201);
  await h.settle();

  assert.equal(h.mails.length, 1);
  const [mail] = h.mails;
  assert.equal(mail.to, "transporteur@exemple.fr");
  assert.equal(mail.subject, "Nouveau message de contact — Zoé Petit");
  assert.equal(mail.replyTo, "zoe@exemple.fr");
  for (const text of ["0612345678", "Cave à vider", "je voudrais un devis.", "Débarras"]) assert.ok(mail.html.includes(text), text);
  assert.ok(mail.html.includes("/admin/dashboard"));
});

test("destinataire : NOTIFY_EMAIL, sinon EMAIL, sinon aucun envoi (sans erreur pour le visiteur)", async () => {
  delete process.env.NOTIFY_EMAIL;
  assert.equal((await h.request("POST", "/devis/sendDevis", { body: devis() })).status, 201);
  await h.settle();
  assert.equal(h.mails.at(-1).to, "envoi@exemple.fr", "repli sur EMAIL");

  process.env.NOTIFY_EMAIL = "   ";
  assert.equal((await h.request("POST", "/messages/send", { body: message() })).status, 201);
  await h.settle();
  assert.equal(h.mails.at(-1).to, "envoi@exemple.fr", "NOTIFY_EMAIL vide : repli sur EMAIL");

  delete process.env.EMAIL;
  const before = h.mails.length;
  const logged = await captureErrors(async () => {
    assert.equal((await h.request("POST", "/devis/sendDevis", { body: devis() })).status, 201);
    await h.settle();
  });
  assert.equal(h.mails.length, before, "aucun destinataire : aucun email");
  assert.ok(logged.some((l) => /ni NOTIFY_EMAIL ni EMAIL/.test(l)));
});

test("tout ce qui vient du visiteur est échappé dans le HTML", async () => {
  const r = await h.request("POST", "/devis/sendDevis", {
    body: devis({
      firstName: "<script>alert(1)</script>",
      lastName: "O'Brien & \"fils\"",
      message: "<img src=x onerror=alert(1)> <a href=\"javascript:alert(2)\">clic</a>",
      startAddress: "<b>gras</b>",
    }),
  });
  assert.equal(r.status, 201);
  await h.settle();
  const [mail] = h.mails;
  assert.ok(!/<script/i.test(mail.html) && !/<img/i.test(mail.html) && !/<b>gras/i.test(mail.html) && !mail.html.includes('<a href="javascript'));
  assert.ok(mail.html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
  assert.ok(mail.html.includes("&lt;img src=x onerror=alert(1)&gt;"));
  assert.ok(mail.html.includes("O&#39;Brien &amp; &quot;fils&quot;"));
  // le seul lien du HTML est celui de l'espace administrateur
  assert.equal([...mail.html.matchAll(/<a /g)].length, 1);

  await h.request("POST", "/messages/send", { body: message({ description: "<iframe src=//evil></iframe>", subject: "<u>x</u>" }) });
  await h.settle();
  assert.ok(!/<iframe|<u>/i.test(h.mails.at(-1).html));
});

test("sujet et Reply-To : pas d'injection d'en-têtes par retour à la ligne ou liste d'adresses", async () => {
  await h.request("POST", "/devis/sendDevis", { body: devis({ lastName: "Lefèvre\r\nBcc: pirate@exemple.fr" }) });
  await h.settle();
  assert.ok(!/[\r\n]/.test(h.mails[0].subject), "le sujet tient sur une ligne");
  assert.ok(h.mails[0].subject.includes("Lefèvre Bcc: pirate@exemple.fr"));

  // deux adresses : refusées dès la création du devis
  assert.equal((await h.request("POST", "/devis/sendDevis", { body: devis({ email: "a@exemple.fr,pirate@exemple.fr" }) })).status, 400);
  // une virgule dans le domaine passe la validation du devis mais n'est jamais utilisée comme Reply-To
  const r = await h.request("POST", "/devis/sendDevis", { body: devis({ email: "a@exemple.fr,pirate.fr" }) });
  assert.equal(r.status, 201);
  await h.settle();
  assert.equal(h.mails[1].replyTo, undefined);
  assert.equal(h.mails[1].to, "transporteur@exemple.fr");
});

test("l'échec de l'envoi ne fait pas échouer la demande du visiteur : il est seulement journalisé", async () => {
  h.failMail(true);
  const logged = await captureErrors(async () => {
    const d = await h.request("POST", "/devis/sendDevis", { body: devis() });
    assert.equal(d.status, 201);
    assert.equal(d.json.message, "Devis envoyé avec succès");
    const m = await h.request("POST", "/messages/send", { body: message() });
    assert.equal(m.status, 201);
    await h.settle();
  });
  assert.equal(h.models.Devis.docs.length, 1, "le devis est enregistré");
  assert.equal(h.models.Message.docs.length, 1, "le message est enregistré");
  assert.equal(h.mails.length, 0);
  assert.ok(logged.some((l) => l.includes("Notification (devis) non envoyée") && l.includes("SMTP indisponible")));
  assert.ok(logged.some((l) => l.includes("Notification (message) non envoyée")));
});

test("un envoi lent ne retarde pas la réponse au visiteur", async () => {
  h.delayMail(700);
  const started = Date.now();
  const r = await h.request("POST", "/devis/sendDevis", { body: devis() });
  const elapsed = Date.now() - started;
  assert.equal(r.status, 201);
  assert.ok(elapsed < 400, `réponse en ${elapsed} ms alors que l'envoi dure 700 ms`);
  await new Promise((resolve) => setTimeout(resolve, 900));
  assert.equal(h.mails.length, 1, "l'email part ensuite");
});

test("aucun email quand la demande est refusée ou quand l'administrateur agit", async () => {
  await h.request("POST", "/devis/sendDevis", { body: devis({ consent: false }) });
  await h.request("POST", "/devis/sendDevis", { body: devis({ email: "pas-un-email" }) });
  await h.request("POST", "/messages/send", { body: message({ consent: false }) });
  await h.request("POST", "/messages/send", { body: { name: "x" } });
  await h.settle();
  assert.equal(h.mails.length, 0);

  const admin = await h.addUser({ email: "admin@exemple.fr", isAdmin: true });
  await h.request("POST", "/devis/sendDevis", { body: devis() });
  await h.settle();
  const id = String(h.models.Devis.docs[0]._id);
  h.mails.length = 0;
  await h.request("PATCH", `/devis/${id}/status`, { cookie: h.cookieFor(admin), body: { status: "traite" } });
  await h.request("DELETE", `/devis/${id}`, { cookie: h.cookieFor(admin) });
  await h.settle();
  assert.equal(h.mails.length, 0);
});
