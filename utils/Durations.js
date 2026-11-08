// Durée lisible en français à partir de millisecondes : « 1 minute », « 2 minutes », « 90 secondes ».
exports.formatDuration = (ms) => {
  const seconds = Math.max(1, Math.round(ms / 1000));
  if (seconds >= 60 && seconds % 60 === 0) {
    const minutes = seconds / 60;
    return `${minutes} minute${minutes > 1 ? "s" : ""}`;
  }
  return `${seconds} seconde${seconds > 1 ? "s" : ""}`;
};
