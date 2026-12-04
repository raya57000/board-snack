// Règles métier du board. Fonctions pures : aucune lecture d'horloge, de réseau ou de stockage ici.
// Tout ce qui décide "quel jour", "quelles tâches", "quoi reporter" est écrit UNE SEULE FOIS dans ce fichier.

// --- Dates -------------------------------------------------------------

// Date locale -> "AAAA-MM-JJ" (jamais toISOString, qui passe en UTC).
export function dateVersCle(d) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// "AAAA-MM-JJ" -> Date locale à midi (midi évite les pièges du changement d'heure).
export function cleVersDate(cle) {
  const [a, m, j] = cle.split("-").map(Number);
  return new Date(a, m - 1, j, 12, 0, 0);
}

// "HH:MM" -> minutes depuis minuit.
export function minutes(hhmm) {
  const [h, m] = String(hhmm || "00:00").split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

// Jour "de travail" en cours : avant l'heure de bascule, on est encore la veille.
// Ex. bascule 03:00, il est 01:30 le 4 -> on est toujours le 3.
export function cleJour(maintenant, bascule = "00:00") {
  const minActuelles = maintenant.getHours() * 60 + maintenant.getMinutes();
  if (minActuelles >= minutes(bascule)) return dateVersCle(maintenant);
  const veille = new Date(maintenant.getFullYear(), maintenant.getMonth(), maintenant.getDate() - 1, 12);
  return dateVersCle(veille);
}

export function decalerCle(cle, nbJours) {
  const d = cleVersDate(cle);
  return dateVersCle(new Date(d.getFullYear(), d.getMonth(), d.getDate() + nbJours, 12));
}

// 1 = lundi ... 7 = dimanche
export function jourSemaine(cle) {
  const j = cleVersDate(cle).getDay();
  return j === 0 ? 7 : j;
}

export const NOMS_JOURS = ["", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"];

// --- Tâches du jour ---------------------------------------------------

// Liste complète des tâches d'un jour donné.
// Chaque tâche : { cle, nom, cat, section, reportee }
// - fixes : celles des sections de la config (tous les jours)
// - hebdo : celles du planning pour ce jour de semaine, rangées dans la section marquée "hebdo"
// - reportées : celles enregistrées dans l'état du jour (calculées à l'ouverture du jour)
export function tachesDuJour(config, planning, cle, etat) {
  const liste = [];
  const sections = (config && config.sections) || [];
  const sectionHebdo = sections.find((s) => s.hebdo);
  for (const r of (etat && etat.reportees) || []) {
    liste.push({ cle: r.cle, nom: r.nom, cat: r.cat, section: r.section, reportee: true, de: r.de });
  }
  for (const s of sections) {
    for (const t of s.taches || []) {
      liste.push({ cle: `${s.id}.${t.id}`, nom: t.nom, cat: t.cat, section: s.id, reportee: false, rappel: !!s.rappel, avant: t.avant || "" });
    }
  }
  if (sectionHebdo) {
    const duJour = (planning && planning.jours && planning.jours[String(jourSemaine(cle))]) || [];
    for (const t of duJour) {
      liste.push({ cle: `hebdo.${t.id}`, nom: t.nom, cat: t.cat, section: sectionHebdo.id, reportee: false, avant: t.avant || "" });
    }
  }
  return liste;
}

// --- Report -----------------------------------------------------------

// Tâches à reporter de la veille vers aujourd'hui.
// Règles :
// - non cochée et non ignorée la veille ;
// - une tâche déjà reportée n'est jamais reportée une 2e fois ;
// - une tâche qui existe déjà aujourd'hui (ex. tâche fixe quotidienne) n'est pas dupliquée.
export function calculerReports(config, planning, cleAujourdhui, etatVeille) {
  if (!etatVeille) return [];
  const cleVeille = decalerCle(cleAujourdhui, -1);
  const hier = tachesDuJour(config, planning, cleVeille, etatVeille);
  const aujourdhui = new Set(tachesDuJour(config, planning, cleAujourdhui, null).map((t) => t.cle));
  const coches = etatVeille.coches || {};
  const ignorees = etatVeille.ignorees || {};
  return hier
    .filter((t) => !t.reportee && !t.rappel && !coches[t.cle] && !ignorees[t.cle] && !aujourdhui.has(t.cle))
    .map((t) => ({ cle: `rep.${t.cle}`, nom: t.nom, cat: t.cat, section: t.section, de: cleVeille }));
}

// État vierge d'un nouveau jour (les coches repartent de zéro à la bascule).
export function nouvelEtat(config, planning, cle, etatVeille) {
  return { jour: cle, coches: {}, ignorees: {}, reportees: calculerReports(config, planning, cle, etatVeille), equipe: "" };
}

// --- Coches -----------------------------------------------------------

// Un tap coche, un second tap décoche. Renvoie un NOUVEL état (l'ancien n'est pas modifié).
export function basculerCoche(etat, cleTache, prenom, heure) {
  const coches = { ...(etat.coches || {}) };
  if (coches[cleTache]) delete coches[cleTache];
  else coches[cleTache] = { par: prenom || "", heure };
  return { ...etat, coches };
}

export function ignorer(etat, cleTache) {
  const ignorees = { ...(etat.ignorees || {}), [cleTache]: true };
  const coches = { ...(etat.coches || {}) };
  delete coches[cleTache];
  return { ...etat, ignorees, coches };
}

// --- Progression ------------------------------------------------------

// Tâches ignorées et simples rappels (ex. ouverture) exclus du total.
// Les relevés de température comptent comme des tâches (un relevé saisi = une tâche faite).
export function progression(taches, etat, releves = []) {
  const ign = (etat && etat.ignorees) || {};
  const coches = (etat && etat.coches) || {};
  const saisis = (etat && etat.releves) || {};
  const comptees = taches.filter((t) => !ign[t.cle] && !t.rappel);
  const faites = comptees.filter((t) => coches[t.cle]).length + releves.filter((r) => saisis[r.cle]).length;
  const total = comptees.length + releves.length;
  return { faites, total, fini: total > 0 && faites === total };
}

// Ordre dans une colonne : à faire en haut (reportées d'abord), faites en bas (dans l'ordre où elles ont été faites).
export function trierColonne(taches, etat) {
  const coches = (etat && etat.coches) || {};
  const rang = (t) => (coches[t.cle] ? 2 : t.reportee ? 0 : 1);
  return taches
    .map((t, i) => ({ t, i }))
    .sort((a, b) => rang(a.t) - rang(b.t) || (rang(a.t) === 2 ? String(coches[a.t.cle].heure).localeCompare(String(coches[b.t.cle].heure)) : 0) || a.i - b.i)
    .map((x) => x.t);
}

// --- Heures limites ---

// "" (rien à signaler), "bientot" (moins de 30 min avant l'heure limite), "retard" (heure limite dépassée).
export function etatHoraire(tache, maintenant, cleDuJour, fait) {
  if (fait || !tache.avant) return "";
  if (dateVersCle(maintenant) !== cleDuJour) return "retard"; // déjà le lendemain (bascule après minuit)
  const min = maintenant.getHours() * 60 + maintenant.getMinutes();
  const limite = minutes(tache.avant);
  if (min >= limite) return "retard";
  if (min >= limite - 30) return "bientot";
  return "";
}

// --- Mémos ------------------------------------------------------------

// Un mémo n'est visible que le jour choisi : il disparaît d'office à la bascule suivante.
export function memosDuJour(memos, cle) {
  return (memos || []).filter((m) => m.date === cle && !m.supprime).sort((a, b) => (a.cree || 0) - (b.cree || 0));
}

// --- Rappels ---

// Une section "rappel" (ex. ouverture) est une liste à relire, sans coche.
// Elle est considérée comme terminée à partir de son heure limite (ex. 11:00) du jour en cours.
export function rappelTermine(section, maintenant, cleDuJour) {
  if (!section || !section.rappel) return false;
  if (dateVersCle(maintenant) !== cleDuJour) return true; // après minuit avec une bascule plus tardive
  const min = maintenant.getHours() * 60 + maintenant.getMinutes();
  return min >= minutes(section.jusqua || "11:00");
}

// --- Mémos d'équipe ---

// Nouveau mémo : pour "ce soir" (le jour en cours) ou "demain". Texte nettoyé et limité.
export function nouveauMemo(texte, auteur, pour, cleDuJour, cree) {
  const t = String(texte || "").trim().slice(0, 280);
  if (!t) return null;
  const date = pour === "demain" ? decalerCle(cleDuJour, 1) : cleDuJour;
  return { date, texte: t, auteur: String(auteur || "").trim() || "Équipe", cree };
}

// --- Relevés de températures (registre hygiène) ---

// Relevés à faire aujourd'hui : chaque appareil de la config, à chaque moment de la section "releves".
export function relevesDuJour(config) {
  const sec = ((config && config.sections) || []).find((s) => s.type === "releves");
  if (!sec) return [];
  const liste = [];
  for (const m of sec.moments || ["Matin", "Soir"]) {
    const moment = typeof m === "string" ? m : m.nom;
    const avant = typeof m === "string" ? "" : m.avant || "";
    for (const a of (config.releves || [])) {
      liste.push({ cle: `${a.id}.${moment}`, appareil: a.id, nom: a.nom, moment, avant, min: a.min, max: a.max, cat: a.cat, section: sec.id });
    }
  }
  return liste;
}

// "3,5" -> 3.5 ; "-18" -> -18 ; texte invalide ou improbable -> null
export function lireTemperature(texte) {
  const t = String(texte ?? "").trim().replace(",", ".");
  if (!/^-?\d{1,2}(\.\d)?$/.test(t)) return null;
  const v = Number(t);
  return v >= -40 && v <= 40 ? v : null;
}

export function horsNorme(valeur, releve) {
  if (typeof valeur !== "number") return false;
  return (typeof releve.min === "number" && valeur < releve.min) || (typeof releve.max === "number" && valeur > releve.max);
}

export function saisirReleve(etat, cleReleve, valeur, par, heure) {
  return { ...etat, releves: { ...(etat.releves || {}), [cleReleve]: { valeur, par: par || "", heure } } };
}

// --- Liste de courses ("Il manque…") ---

export function nouveauManque(produit, par, cleDuJour, cree) {
  const p = String(produit || "").trim().slice(0, 80);
  if (!p) return null;
  return { produit: p, par: String(par || "").trim() || "Équipe", date: cleDuJour, cree, achete: false };
}

// --- Bilan d'une journée (pour le gérant) ---

export function bilan(config, planning, cle, etat) {
  const e = etat || {};
  const taches = tachesDuJour(config, planning, cle, e);
  const releves = relevesDuJour(config);
  const coches = e.coches || {};
  const ign = e.ignorees || {};
  const saisis = e.releves || {};
  const parPersonne = {};
  for (const c of Object.values(coches)) if (c.par) parPersonne[c.par] = (parPersonne[c.par] || 0) + 1;
  for (const r of Object.values(saisis)) if (r.par) parPersonne[r.par] = (parPersonne[r.par] || 0) + 1;
  return {
    actionsManquantes: releves.filter((r) => saisis[r.cle] && horsNorme(saisis[r.cle].valeur, r) && !saisis[r.cle].action),
    prog: progression(taches, e, releves),
    nonFaites: taches.filter((t) => !t.rappel && !ign[t.cle] && !coches[t.cle]),
    ignorees: taches.filter((t) => ign[t.cle]),
    parPersonne,
    temperatures: {
      manquants: releves.filter((r) => !saisis[r.cle]),
      horsNorme: releves.filter((r) => saisis[r.cle] && horsNorme(saisis[r.cle].valeur, r)).map((r) => ({ ...r, ...saisis[r.cle] })),
      saisis: releves.filter((r) => saisis[r.cle]).map((r) => ({ ...r, ...saisis[r.cle] })),
    },
  };
}

// Action corrective notée quand une température est hors norme (obligatoire dans le plan de maîtrise sanitaire).
export function ajouterAction(etat, cleReleve, action) {
  const r = (etat.releves || {})[cleReleve];
  if (!r) return etat;
  return { ...etat, releves: { ...etat.releves, [cleReleve]: { ...r, action } } };
}

// --- Étiquettes : produits ouverts ou préparés, avec leur date limite après ouverture ---

// duree du produit en heures (ex. 72 = 3 jours). Dates en millisecondes.
export function nouvelleEtiquette(produit, par, maintenant) {
  const ouvert = maintenant.getTime();
  return { produit: produit.id, nom: produit.nom, cat: produit.cat || "", par: par || "", ouvert,
    limite: ouvert + (Number(produit.duree) || 24) * 3600 * 1000, fin: null };
}

// "ok", "bientot" (moins de 6 h ou dernier quart du délai), "perime" (date dépassée), "fini" (terminé ou jeté)
export function etatEtiquette(e, maintenant) {
  if (e.fin) return "fini";
  const t = maintenant.getTime();
  if (t >= e.limite) return "perime";
  const reste = e.limite - t;
  if (reste <= 6 * 3600 * 1000 || reste <= (e.limite - e.ouvert) / 4) return "bientot";
  return "ok";
}

export function terminerEtiquette(e, motif, par, maintenant) {
  return { ...e, fin: { motif, par: par || "", quand: maintenant.getTime() } };
}

// Étiquettes encore en cours, la plus urgente d'abord.
export function etiquettesEnCours(liste) {
  return (liste || []).filter((e) => !e.fin && !e.supprime).sort((a, b) => a.limite - b.limite);
}
