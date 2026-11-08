// Règle de mot de passe, identique à celle du front (perfectTransport_frontend/src/config/auth.js) :
// 8 caractères au minimum. Le maximum de 72 existe parce que bcrypt ignore silencieusement tout ce qui dépasse :
// sans lui, un mot de passe plus long serait accepté mais seuls ses 72 premiers caractères compteraient.
exports.PASSWORD_MIN_LENGTH = 8;
exports.PASSWORD_MAX_LENGTH = 72;

// Renvoie le message d'erreur (en français) si le mot de passe est refusé, sinon null.
exports.passwordError = (password) => {
  if (typeof password !== "string" || password.length === 0) {
    return "Veuillez saisir un mot de passe";
  }
  if (password.length < exports.PASSWORD_MIN_LENGTH) {
    return `Le mot de passe doit contenir au moins ${exports.PASSWORD_MIN_LENGTH} caractères`;
  }
  if (password.length > exports.PASSWORD_MAX_LENGTH) {
    return `Le mot de passe ne doit pas dépasser ${exports.PASSWORD_MAX_LENGTH} caractères`;
  }
  return null;
};
