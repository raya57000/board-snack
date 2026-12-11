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
  liste.push(...tachesHuile(config, etat)); // en tête : l'huile du matin est la première chose à faire
  for (const s of sections) {
    for (const t of s.taches || []) {
      if (Array.isArray(t.jours) && !t.jours.includes(jourSemaine(cle))) continue; // tâche d'un jour précis (ex. ménage du lundi)
      if (Array.isArray(t.creneaux) && t.creneaux.length) {
        // Tâche répétée dans la journée (ex. toilettes avant 11h, 15h, 18h) : un passage par créneau.
        t.creneaux.forEach((hh, i) => liste.push({ cle: `${s.id}.${t.id}@${hh}`, nom: t.nom, cat: t.cat, section: s.id, reportee: false,
          rappel: !!s.rappel, nuit: !!s.nuit, avant: hh, debut: i > 0 ? t.creneaux[i - 1] : "", creneau: true, consigne: t.consigne || "" }));
        continue;
      }
      liste.push({ cle: `${s.id}.${t.id}`, nom: t.nom, cat: t.cat, section: s.id, reportee: false, rappel: !!s.rappel, nuit: !!s.nuit, avant: t.avant || "", consigne: t.consigne || "", quantite: t.quantite || "", pourDemain: !!t.pourDemain });
    }
  }
  if (sectionHebdo) {
    const duJour = (planning && planning.jours && planning.jours[String(jourSemaine(cle))]) || [];
    for (const t of duJour) {
      liste.push({ cle: `hebdo.${t.id}`, nom: t.nom, cat: t.cat, section: sectionHebdo.id, reportee: false, avant: t.avant || "", consigne: t.consigne || "" });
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
    .filter((t) => !t.reportee && !t.rappel && !t.nuit && !t.huile && !t.creneau && !coches[t.cle] && !ignorees[t.cle] && !aujourdhui.has(t.cle))
    .map((t) => ({ cle: `rep.${t.cle}`, nom: t.nom, cat: t.cat, section: t.section, de: cleVeille }));
}

// État vierge d'un nouveau jour (les coches repartent de zéro à la bascule).
export function nouvelEtat(config, planning, cle, etatVeille) {
  return { jour: cle, coches: {}, ignorees: {}, reportees: calculerReports(config, planning, cle, etatVeille), equipe: "",
    huileVeille: (etatVeille && etatVeille.huile) || {} };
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

// Tâches ignorées, simples rappels (ex. ouverture) et ménage de nuit exclus du total de l'équipe.
// Les relevés de température comptent comme des tâches (un relevé saisi = une tâche faite).
export function progression(taches, etat, releves = []) {
  const ign = (etat && etat.ignorees) || {};
  const coches = (etat && etat.coches) || {};
  const saisis = (etat && etat.releves) || {};
  const comptees = taches.filter((t) => !ign[t.cle] && !t.rappel && !t.nuit);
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
  if (!section || !section.rappel || !section.jusqua) return false; // sans heure limite : simple liste à relire (ex. ménage de nuit)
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
    prog: progression(taches, e, releves),
    nonFaites: taches.filter((t) => !t.rappel && !t.nuit && !ign[t.cle] && !coches[t.cle]),
    menage: (() => { const l = taches.filter((t) => t.nuit && !ign[t.cle]); return { faites: l.filter((t) => coches[t.cle]).length, total: l.length, nonFaites: l.filter((t) => !coches[t.cle]) }; })(),
    ignorees: taches.filter((t) => ign[t.cle]),
    parPersonne,
    temperatures: {
      manquants: releves.filter((r) => !saisis[r.cle]),
      horsNorme: releves.filter((r) => saisis[r.cle] && horsNorme(saisis[r.cle].valeur, r)).map((r) => ({ ...r, ...saisis[r.cle] })),
      saisis: releves.filter((r) => saisis[r.cle]).map((r) => ({ ...r, ...saisis[r.cle] })),
    },
  };
}

// --- Ménage de nuit ---

// La section "nuit" s'affiche toute seule entre son heure de début (ex. 00:30) et de fin (ex. 06:00).
export function nuitActive(section, maintenant) {
  if (!section || !section.nuit) return false;
  const min = maintenant.getHours() * 60 + maintenant.getMinutes();
  const de = minutes(section.de || "00:30");
  const a = minutes(section.a || "06:00");
  return de <= a ? min >= de && min < a : min >= de || min < a; // gère aussi une plage qui passe minuit
}

// --- Mise en place : faite l'après-midi, recomplétée le soir pour le lendemain ---

// À partir de l'heure "soir" de la section (ex. 21:00), et après minuit, on passe en mode "pour demain".
export function modeSoir(section, maintenant, cleDuJour) {
  if (!section || !section.soir) return false;
  if (dateVersCle(maintenant) !== cleDuJour) return true;
  return maintenant.getHours() * 60 + maintenant.getMinutes() >= minutes(section.soir);
}
// Clé de la coche du soir pour une tâche de mise en place (ne compte pas dans la progression : c'est du bonus).
export const cleSoir = (cleTache) => `${cleTache}.soir`;
export function pourDemain(toutes, etat) {
  const coches = (etat && etat.coches) || {};
  const taches = toutes.filter((t) => t.pourDemain); // seuls les produits marqués "pour demain" (sauces, garnitures)
  return { faites: taches.filter((t) => coches[cleSoir(t.cle)]).length, total: taches.length };
}

// --- FAQ ---

const sansAccents = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
export function chercherFaq(items, recherche) {
  const mots = sansAccents(recherche).split(/\s+/).filter(Boolean);
  if (!mots.length) return items || [];
  return (items || []).filter((it) => { const t = sansAccents(`${it.q} ${it.r} ${it.cat || ""}`); return mots.every((m) => t.includes(m)); });
}

// --- Huile des friteuses ---
// Le soir (fermeture) : on teste chaque friteuse et on note le % de composés polaires.
// Le lendemain matin (mise en place, avant 10h30) : changer si > seuil (20 %), sinon simple vérification.

export function tachesHuile(config, etat) {
  const h = config && config.huile;
  if (!h || !(h.friteuses || []).length) return [];
  const seuil = Number(h.seuil) || 20;
  const veille = (etat && etat.huileVeille) || {};
  const liste = [];
  for (const f of h.friteuses) {
    const v = veille[f.id];
    const pct = v ? `${String(v.valeur).replace(".", ",")} %` : "";
    const changer = v && v.valeur > seuil;
    liste.push({
      cle: `huile.matin.${f.id}`, section: h.matin.section, cat: f.cat || "Cuisine", avant: h.matin.avant || "", huile: "matin",
      nom: changer ? `Changer l’huile · ${f.nom}` : v ? `Vérifier l’huile · ${f.nom}` : `Tester l’huile · ${f.nom}`,
      consigne: changer ? `Hier soir : ${pct} (plus de ${seuil} %)` : v ? `Hier soir : ${pct} · pas besoin de changer` : "Pas testée hier soir : tester avant de démarrer",
      changer: !!changer, reportee: false,
    });
    liste.push({ cle: `huile.soir.${f.id}`, section: h.soir.section, cat: f.cat || "Cuisine", avant: h.soir.avant || "", huile: "soir",
      friteuse: f.id, nom: `Tester l’huile · ${f.nom}`, consigne: "Fin de service : noter le % du testeur", reportee: false });
  }
  return liste;
}

// "18", "18,5" -> nombre entre 0 et 60 ; sinon null
export function lirePourcentage(texte) {
  const t = String(texte ?? "").trim().replace(",", ".");
  if (!/^\d{1,2}(\.\d)?$/.test(t)) return null;
  const v = Number(t);
  return v >= 0 && v <= 60 ? v : null;
}

// Noter le test du soir : la valeur sert le lendemain matin, et la tâche du soir est cochée.
export function noterHuile(etat, friteuse, valeur, par, heure) {
  return { ...etat, huile: { ...(etat.huile || {}), [friteuse]: { valeur, par: par || "", heure } },
    coches: { ...(etat.coches || {}), [`huile.soir.${friteuse}`]: { par: par || "", heure } } };
}

// Une tâche à créneaux ne s'affiche que pendant son créneau : du créneau précédent (ou du matin) jusqu'à son heure.
// Passé son heure, elle disparaît, faite ou pas (le bilan du gérant garde la trace de chaque passage).
export function visibleMaintenant(tache, maintenant, cleDuJour) {
  if (!tache.creneau) return true;
  if (dateVersCle(maintenant) !== cleDuJour) return false;
  const min = maintenant.getHours() * 60 + maintenant.getMinutes();
  return min < minutes(tache.avant) && (!tache.debut || min >= minutes(tache.debut));
}

// Mémos du gérant pas encore lus sur la tablette (pour la sonnerie et la fenêtre « J'ai lu »).
export function memosGerantNonLus(memos, cle, lus) {
  const vus = new Set(lus || []);
  return memosDuJour(memos, cle).filter((m) => (m.auteur || "Gérant") === "Gérant" && !vus.has(m.id));
}
