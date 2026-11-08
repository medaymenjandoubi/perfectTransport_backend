// Email de notification envoyé au transporteur quand un devis ou un message de contact est enregistré.
// Règles :
// - destinataire : NOTIFY_EMAIL, sinon EMAIL ; sans destinataire, rien n'est envoyé
// - Reply-To : l'adresse du client, pour répondre directement depuis la messagerie
// - tout ce qui vient du visiteur est échappé dans le HTML et nettoyé dans le sujet (pas d'injection d'en-têtes)
// - jamais bloquant : les fonctions notify* ne lèvent aucune erreur, un échec est seulement journalisé
const { sendMail } = require("./Emails");
const { SERVICE_LABELS, formatDate, formatDateTime } = require("./Labels");

const EMAIL_PATTERN = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/;

const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// une seule ligne, sans saut de ligne ni tabulation (sujet de l'email)
const oneLine = (value, max = 150) => String(value ?? "").replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

const recipient = () => (process.env.NOTIFY_EMAIL || "").trim() || (process.env.EMAIL || "").trim();

// lien vers l'espace administrateur : première origine de ORIGIN
const adminLink = () => {
  const origin = (process.env.ORIGIN || "").split(",")[0].trim().replace(/\/+$/, "");
  return origin ? `${origin}/admin/dashboard` : "";
};

const fullName = (first, last) => oneLine(`${first ?? ""} ${last ?? ""}`, 100);

const present = (value) => value !== undefined && value !== null && String(value).trim() !== "";

const buildEmail = ({ title, rows, link }) => {
  const shown = rows.filter(([, value]) => present(value));

  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1F2A37;max-width:640px">
<h2 style="font-size:18px;margin:0 0 16px">${escapeHtml(title)}</h2>
<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse">
${shown
  .map(
    ([label, value]) =>
      `<tr><td style="padding:6px 12px 6px 0;vertical-align:top;color:#5A6675;white-space:nowrap">${escapeHtml(label)}</td><td style="padding:6px 0;vertical-align:top;white-space:pre-wrap;word-break:break-word">${escapeHtml(value)}</td></tr>`
  )
  .join("\n")}
</table>
<p style="margin:20px 0 0">Pour répondre, répondez simplement à cet email : votre réponse partira directement vers le client.</p>
${link ? `<p style="margin:12px 0 0"><a href="${escapeHtml(link)}">Ouvrir l'espace administrateur</a></p>` : ""}
</div>`;

  const text = [title, "", ...shown.map(([label, value]) => `${label} : ${value}`), "", "Pour répondre, répondez simplement à cet email.", link ? `Espace administrateur : ${link}` : ""]
    .join("\n")
    .trim();

  return { html, text };
};

const deliver = async (kind, { subject, title, rows, replyTo }) => {
  try {
    const to = recipient();
    if (!to) {
      console.error(`Notification (${kind}) non envoyée : ni NOTIFY_EMAIL ni EMAIL n'est renseigné`);
      return;
    }
    const { html, text } = buildEmail({ title, rows, link: adminLink() });
    await sendMail(to, subject, html, {
      text,
      replyTo: typeof replyTo === "string" && EMAIL_PATTERN.test(replyTo.trim()) ? replyTo.trim() : undefined,
    });
  } catch (error) {
    console.error(`Notification (${kind}) non envoyée :`, error && error.message ? error.message : error);
  }
};

exports.notifyNewDevis = (devis) => {
  const d = devis && typeof devis.toObject === "function" ? devis.toObject() : devis || {};
  const service = SERVICE_LABELS[d.serviceType] || oneLine(d.serviceType, 50);
  const name = fullName(d.firstName, d.lastName);

  return deliver("devis", {
    subject: `Nouvelle demande de devis : ${service} — ${name}`,
    title: `Nouvelle demande de devis : ${service}`,
    replyTo: d.email,
    rows: [
      ["Service", service],
      ["Nom", name],
      ["Email", d.email],
      ["Téléphone", d.phone],
      ["Adresse de départ", d.startAddress],
      ["Adresse de destination", d.endAddress],
      ["Déménageurs", d.workers],
      ["Camions", d.trucks],
      ["Objets fragiles", d.fragileItems],
      ["Poids total (kg)", d.totalWeight],
      ["Date de livraison", formatDate(d.deliveryDate)],
      ["Heure de livraison", d.deliveryTime],
      ["Type de véhicule", d.vehicleType],
      ["Début de location", formatDate(d.startDate)],
      ["Fin de location", formatDate(d.endDate)],
      ["Passagers", d.passengers],
      ["Message", d.message],
      ["Reçue le", formatDateTime(d.createdAt || new Date())],
    ],
  });
};

exports.notifyNewMessage = (message) => {
  const m = message && typeof message.toObject === "function" ? message.toObject() : message || {};
  const name = fullName(m.name, m.lastName);

  return deliver("message", {
    subject: `Nouveau message de contact — ${name}`,
    title: "Nouveau message de contact",
    replyTo: m.email,
    rows: [
      ["Nom", name],
      ["Email", m.email],
      ["Téléphone", m.phone],
      ["Prestation", m.serviceType],
      ["Objet", m.subject],
      ["Message", m.description],
      ["Reçu le", formatDateTime(m.createdAt || new Date())],
    ],
  });
};
