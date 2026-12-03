// Petits outils d'affichage partagés.
import { cleVersDate } from "./regles.js";

// Tout texte venant des données passe par ici avant d'entrer dans le HTML.
export function esc(v) {
  return String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

export function heureCourte(d = new Date()) {
  return d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
}

// "jeudi 3 décembre" avec majuscule
export function dateLongue(cle) {
  const s = cleVersDate(cle).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function dateCourte(cle) {
  return cleVersDate(cle).toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" }).replace(/\./g, "");
}

export function couleurCat(config, cat) {
  return (config && config.categories && config.categories[cat]) || "#b99a7a";
}

export function idUnique() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}
