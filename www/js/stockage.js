// Stockage des documents. La copie locale est TOUJOURS la source de vérité pour l'affichage :
// l'appli fonctionne sans réseau, et la synchro tourne en arrière-plan quand il y a du réseau.
//
// Un document = { data, maj } rangé sous un chemin : "app/config", "app/planning", "memos/<id>", "jours/AAAA-MM-JJ".
// Propriété des données (évite les conflits) :
//   - la tablette est seule à écrire "jours/..." (coches, reports) ;
//   - planning et mémos peuvent venir de la tablette (mode gérant) ou du téléphone : le plus récent gagne.

import * as Serveur from "./serveur.js";

const P = "board:doc:";
const FILE = "board:aEnvoyer";
const CURSEUR = "board:dernierRecu";
let role = "tablette";
const ecouteurs = new Set();
export const synchro = { configure: false, connecte: false, enLigne: false, enAttente: 0, derniere: null, erreur: "" };

// --- Lecture / écriture locales (ne plantent jamais) ---
function lireBrut(chemin) { try { return JSON.parse(localStorage.getItem(P + chemin)); } catch { return null; } }
function ecrireBrut(chemin, doc) { try { localStorage.setItem(P + chemin, JSON.stringify(doc)); } catch { /* stockage plein */ } }
function lireFile() { try { return JSON.parse(localStorage.getItem(FILE)) || []; } catch { return []; } }
function ecrireFile(f) { try { localStorage.setItem(FILE, JSON.stringify(f)); } catch { /* rien */ } synchro.enAttente = f.length; }

export function lire(chemin) { const d = lireBrut(chemin); return d ? d.data : null; }

// Tous les documents sous un préfixe, ex. lister("memos") -> [{ id, ...data }]
export function lister(prefixe) {
  const res = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k.startsWith(P + prefixe + "/")) {
        const d = lireBrut(k.slice(P.length));
        if (d) res.push({ id: k.slice(P.length + prefixe.length + 1), ...d.data });
      }
    }
  } catch { /* rien */ }
  return res;
}

export function ecrire(chemin, data) {
  ecrireBrut(chemin, { data, maj: Date.now() });
  const f = lireFile();
  if (!f.includes(chemin)) f.push(chemin);
  ecrireFile(f);
  prevenir();
  planifier(800);
}

export function surChangement(f) { ecouteurs.add(f); }
function prevenir() { for (const f of ecouteurs) f(synchro); }

// Contenu par défaut (fichiers livrés avec l'appli). maj = 0 : tout ce qui vient du serveur ou du gérant le remplace.
// Une nouvelle version de l'appli remplace l'ancien contenu par défaut, jamais ce que le gérant a modifié.
export function semer(chemin, data) {
  const local = lireBrut(chemin);
  if (data && (!local || local.maj === 0)) ecrireBrut(chemin, { data, maj: 0 });
}

// --- Synchronisation ---
export async function demarrer(r) {
  role = r;
  synchro.configure = await Serveur.chargerReglages();
  synchro.connecte = Serveur.estConnecte();
  synchro.enAttente = lireFile().length;
  window.addEventListener("online", () => planifier(500));
  setInterval(() => planifier(0), role === "tablette" ? 20000 : 15000);
  planifier(0);
}

let minuteur = null;
function planifier(ms) { clearTimeout(minuteur); minuteur = setTimeout(synchroniser, ms); }

let enCours = false;
export async function synchroniser() {
  synchro.connecte = Serveur.estConnecte();
  if (enCours || !synchro.configure || !synchro.connecte) { prevenir(); return; }
  enCours = true;
  try {
    // 1) envoyer ce qui attend (document entier : aucun doublon possible, même après des jours sans réseau)
    const file = lireFile();
    if (file.length) {
      const docs = file.map((c) => ({ chemin: c, ...lireBrut(c) })).filter((d) => d.data);
      if (docs.length) await Serveur.envoyer(docs.map((d) => ({ chemin: d.chemin, data: d.data, maj: d.maj })));
      // ne retirer que ce qui n'a pas rechangé pendant l'envoi
      ecrireFile(lireFile().filter((c) => { const d = docs.find((x) => x.chemin === c); return !d || lireBrut(c).maj !== d.maj; }));
    }
    // 2) recevoir les nouveautés
    let change = false;
    for (;;) {
      const lignes = await Serveur.recevoir(localStorage.getItem(CURSEUR));
      for (const l of lignes) {
        if (role === "tablette" && l.chemin.startsWith("jours/")) continue; // la tablette est seule maître des coches
        const local = lireBrut(l.chemin);
        const enAttente = lireFile().includes(l.chemin);
        if (!local || (l.maj >= local.maj && !enAttente)) { ecrireBrut(l.chemin, { data: l.data, maj: l.maj }); change = true; }
      }
      if (lignes.length) localStorage.setItem(CURSEUR, lignes[lignes.length - 1].recu);
      if (lignes.length < 1000) break;
    }
    synchro.enLigne = true;
    synchro.erreur = "";
    synchro.derniere = new Date();
    if (change) for (const f of ecouteurs) f(synchro, true);
  } catch (e) {
    synchro.enLigne = false;
    synchro.connecte = Serveur.estConnecte();
    synchro.erreur = e.message;
  } finally {
    enCours = false;
    prevenir();
  }
}
