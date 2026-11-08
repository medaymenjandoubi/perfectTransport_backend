const rateLimit = require("express-rate-limit");

const TOO_MANY = "Trop de tentatives, réessayez dans quelques minutes";

// options.skipSuccessfulRequests : seules les requêtes refusées (statut 400 et plus) comptent
// (un visiteur qui se connecte normalement n'est jamais bloqué, une personne qui devine des mots de passe l'est vite)
const build = (windowMinutes, max, message, options = {}) =>
  rateLimit({
    windowMs: windowMinutes * 60 * 1000,
    limit: max,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message },
    ...options,
  });

// Routes sensibles de /auth : chaque route a son propre compteur, par adresse IP (la vraie IP du client derrière nginx :
// voir « trust proxy » dans index.js). check-auth et logout n'ont pas de limiteur : ils sont appelés à chaque page.
exports.authLimiters = {
  login: build(15, 10, TOO_MANY, { skipSuccessfulRequests: true }),
  signup: build(15, 10, TOO_MANY),
  verifyOtp: build(15, 10, TOO_MANY, { skipSuccessfulRequests: true }),
  resendOtp: build(15, 5, TOO_MANY), // envoie un email
  forgotPassword: build(15, 5, TOO_MANY), // envoie un email
  resetPassword: build(15, 10, TOO_MANY, { skipSuccessfulRequests: true }),
};

// changement de mot de passe et suppression du compte (le mot de passe actuel est demandé : seuls les échecs comptent)
exports.accountLimiter = build(15, 10, TOO_MANY, { skipSuccessfulRequests: true });

// modifications des images du site (administrateur) : limite large, mais finie
exports.uploadLimiter = build(15, 120, "Trop de modifications d'images, réessayez dans quelques minutes");

// changements de statut, suppressions et export des devis et messages (administrateur)
exports.adminLimiter = build(15, 300, "Trop d'actions en peu de temps, réessayez dans quelques minutes");

// /devis et /messages : protège contre le spam de formulaires
exports.formLimiter = build(15, 20, "Trop de demandes, réessayez dans quelques minutes");
