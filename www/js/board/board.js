// Board du jour (tablette). Tout est enregistré sur la tablette d'abord ; la synchro suit quand il y a du réseau.
// L'équipe peut : cocher / décocher, ignorer une tâche reportée, saisir une température,
// laisser un mot, signaler un produit qui manque.
import * as R from "../regles.js";
import * as S from "../stockage.js";
import { esc, heureCourte, dateLongue, couleurCat, idUnique } from "../outils.js";

const cheminJour = (cle) => `jours/${cle}`;
// fenetre : null | { type: "prenom" | "mot" | "manque" | "temp", ... }
const st = { cle: null, etat: null, section: null, fenetre: null, apresPrenom: null, minute: "", toast: "" };
const derniersTaps = new Map(); // anti double-tap
let racine;
let actif = false;
let ouvrirGerant = () => {};

const config = () => S.lire("app/config");
const planning = () => S.lire("app/planning");
const memos = () => S.lister("memos").filter((m) => !m.supprime);
const COCHE = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const h = (hhmm) => String(hhmm || "").replace(":", "h");
const degres = (v) => `${String(v).replace(".", ",")} °C`;

export function demarrerBoard(el, { versGerant }) {
  racine = el;
  actif = true;
  ouvrirGerant = versGerant;
  verifierJour();
  dessiner();
  S.surChangement(() => { if (actif && !st.fenetre) dessiner(); }); // jamais de redessin pendant une saisie
  setInterval(tic, 1000);
}
export function reprendreBoard() { actif = true; st.cle = null; verifierJour(); dessiner(); }
export function suspendreBoard() { actif = false; }

// Chaque seconde : horloge. Chaque nouvelle minute : couleurs des heures limites, ouverture qui passe en OK à 11h.
function tic() {
  if (!actif) return;
  const hc = racine.querySelector(".horloge");
  if (hc) hc.textContent = heureCourte();
  verifierJour();
  verifierMemos();
  const m = heureCourte();
  if (m !== st.minute && !st.fenetre) {
    const avant = rappelsFinis();
    st.minute = m;
    if (avant !== st.rappels) { st.section = null; st.rappels = avant; } // ouverture finie à 11h, début ou fin du ménage de nuit
    dessiner();
  }
}
function rappelsFinis() {
  const c = config();
  const maintenant = new Date();
  return ((c && c.sections) || []).map((s) => `${R.rappelTermine(s, maintenant, st.cle)}${R.nuitActive(s, maintenant)}`).join();
}

// --- Bascule de jour : un nouveau jour = coches à zéro + reports de la veille ---
function verifierJour() {
  const c = config();
  if (!c) return;
  const cle = R.cleJour(new Date(), c.bascule);
  if (cle === st.cle) return;
  let etat = S.lire(cheminJour(cle));
  if (!etat) {
    const veille = S.lire(cheminJour(R.decalerCle(cle, -1)));
    etat = R.nouvelEtat(c, planning(), cle, veille);
    S.ecrire(cheminJour(cle), etat);
  }
  st.cle = cle;
  st.etat = etat;
  st.section = null;
  st.rappels = rappelsFinis(); // état de départ : la prochaine bascule (11h, 0h30, 6h) ramènera sur le bon onglet
  st.fenetre = null;
  dessiner();
}

function changerEtat(nouveau) {
  st.etat = nouveau;
  S.ecrire(cheminJour(st.cle), nouveau);
  dessiner();
}

// Toute action qui enregistre un nom passe par ici : si personne n'est choisi, on demande d'abord le prénom.
function avecPrenom(action) {
  if (st.etat.equipe) { action(st.etat.equipe); return; }
  st.apresPrenom = action;
  st.fenetre = { type: "prenom" };
  dessiner();
}
function choisirPrenom(prenom) {
  const suite = st.apresPrenom;
  st.apresPrenom = null;
  st.fenetre = null;
  st.etat = { ...st.etat, equipe: prenom };
  S.ecrire(cheminJour(st.cle), st.etat);
  if (suite) suite(prenom); else dessiner();
}

// --- Actions ---
function taper(cleTache) {
  if (cleTache.startsWith("huile.soir.")) { ouvrirHuile(cleTache.slice("huile.soir.".length)); return; }
  const maintenant = Date.now();
  if (maintenant - (derniersTaps.get(cleTache) || 0) < 600) return; // deux taps trop rapprochés = un seul
  derniersTaps.set(cleTache, maintenant);
  if (st.etat.coches && st.etat.coches[cleTache]) { changerEtat(R.basculerCoche(st.etat, cleTache, "", "")); return; }
  avecPrenom((p) => changerEtat(R.basculerCoche(st.etat, cleTache, p, heureCourte())));
}

// Test d'huile du soir : on tape le % de composés polaires lu sur le testeur.
function ouvrirHuile(friteuse) {
  avecPrenom(() => {
    const deja = (st.etat.huile || {})[friteuse];
    st.fenetre = { type: "huile", friteuse, saisie: deja ? String(deja.valeur).replace(".", ",") : "", erreur: "" };
    dessiner();
  });
}
function toucheHuile(t) {
  const f = st.fenetre;
  f.erreur = "";
  if (t === "efface") f.saisie = f.saisie.slice(0, -1);
  else if (t === "virgule") { if (!f.saisie.includes(",")) f.saisie += f.saisie ? "," : "0,"; }
  else if (t === "valider") {
    const v = R.lirePourcentage(f.saisie);
    if (v === null) { f.erreur = "Pourcentage pas valable"; dessiner(); return; }
    st.fenetre = null;
    changerEtat(R.noterHuile(st.etat, f.friteuse, v, st.etat.equipe, heureCourte()));
    return;
  } else if (f.saisie.replace(",", "").length < 3) f.saisie += t;
  dessiner();
}

function ouvrirTemperature(cleReleve) {
  avecPrenom(() => {
    const deja = (st.etat.releves || {})[cleReleve];
    st.fenetre = { type: "temp", cle: cleReleve, saisie: deja ? String(deja.valeur).replace(".", ",") : "", erreur: "" };
    dessiner();
  });
}
function toucheTemperature(t) {
  const f = st.fenetre;
  f.erreur = "";
  if (t === "efface") f.saisie = f.saisie.slice(0, -1);
  else if (t === "moins") f.saisie = f.saisie.startsWith("-") ? f.saisie.slice(1) : "-" + f.saisie;
  else if (t === "virgule") { if (!f.saisie.includes(",")) f.saisie += f.saisie.replace("-", "") ? "," : "0,"; }
  else if (t === "valider") {
    const v = R.lireTemperature(f.saisie);
    if (v === null) { f.erreur = "Température pas valable"; dessiner(); return; }
    st.fenetre = null;
    changerEtat(R.saisirReleve(st.etat, f.cle, v, st.etat.equipe, heureCourte()));
    return;
  } else if (f.saisie.replace(/[-,]/g, "").length < 3) f.saisie += t;
  dessiner();
}

function ouvrirMot() { st.fenetre = { type: "mot", auteur: st.etat.equipe || "", pour: "soir", texte: "", erreur: "" }; dessiner(); focus("#mot"); }
function publierMot() {
  const f = st.fenetre;
  if (!f.auteur) { f.erreur = "Choisis qui écrit."; dessiner(); return; }
  const memo = R.nouveauMemo(f.texte, f.auteur, f.pour, st.cle, Date.now());
  if (!memo) { f.erreur = "Écris ton message."; dessiner(); return; }
  S.ecrire(`memos/${idUnique()}`, memo);
  fermer("Mot publié pour l’équipe.");
}

function ouvrirManque() { st.fenetre = { type: "manque", par: st.etat.equipe || "", produit: "", erreur: "" }; dessiner(); focus("#produit"); }
function publierManque() {
  const f = st.fenetre;
  if (!f.par) { f.erreur = "Choisis qui signale."; dessiner(); return; }
  const m = R.nouveauManque(f.produit, f.par, st.cle, Date.now());
  if (!m) { f.erreur = "Écris ce qui manque."; dessiner(); return; }
  S.ecrire(`manques/${idUnique()}`, m);
  fermer(`« ${m.produit} » ajouté à la liste de courses.`);
}

function fermer(toast) {
  st.fenetre = null;
  st.toast = toast || "";
  dessiner();
  if (toast) setTimeout(() => { st.toast = ""; if (!st.fenetre) dessiner(); }, 3500);
}
function focus(sel) { const z = racine.querySelector(sel); if (z) z.focus(); }

// --- Affichage ---
function texteSynchro() {
  const s = S.synchro;
  if (!s.configure || !s.connecte) return { cls: "neutre", txt: "● Enregistré sur la tablette" };
  if (!s.enLigne) return { cls: "hors", txt: "● Sans internet : tout est gardé sur la tablette" };
  return s.enAttente ? { cls: "", txt: "● Envoi en cours…" } : { cls: "", txt: "● Synchronisé" };
}

function dessiner() {
  if (!actif) return;
  const c = config();
  if (!c || !st.etat) { racine.innerHTML = `<p class="message-central">Ouverture de la journée…</p>`; return; }

  const maintenant = new Date();
  const sections = c.sections || [];
  const taches = R.tachesDuJour(c, planning(), st.cle, st.etat);
  const releves = R.relevesDuJour(c);
  const saisis = st.etat.releves || {};
  const prog = R.progression(taches, st.etat, releves);
  const memosJour = R.memosDuJour(memos(), st.cle);
  const coches = st.etat.coches || {};
  const ign = st.etat.ignorees || {};
  // Tâches répétées (toilettes 11h/15h/18h) : seulement le passage en cours.
  const visibles = (sId) => taches.filter((t) => t.section === sId && !ign[t.cle] && R.visibleMaintenant(t, maintenant, st.cle));
  const rappelFini = (s) => R.rappelTermine(s, maintenant, st.cle);
  const horaire = (t, fait) => R.etatHoraire(t, maintenant, st.cle, fait);

  // Onglets visibles : le ménage de nuit n'apparaît que pendant la nuit (de minuit à 6h).
  // L'ouverture disparaît une fois son heure passée (11h).
  const visiblesNav = sections.filter((s) => (!s.nuit || R.nuitActive(s, maintenant)) && !(s.rappel && s.jusqua && rappelFini(s)));
  const DEMAIN = "__demain"; // vue spéciale ouverte par le bandeau bleu du soir
  const secSoir = sections.find((s) => R.modeSoir(s, maintenant, st.cle));
  if (st.section === DEMAIN && !secSoir) st.section = null;

  // Onglet ouvert : celui choisi ; sinon le ménage la nuit ; sinon la première partie pas finie ; sinon l'ouverture.
  if (st.section !== DEMAIN && (!st.section || !visiblesNav.some((s) => s.id === st.section))) {
    const nuitEnCours = visiblesNav.find((s) => s.nuit);
    const rappelEnCours = visiblesNav.find((s) => s.rappel && !s.nuit && !rappelFini(s) && visibles(s.id).length);
    const pasFinie = visiblesNav.find((s) => !s.rappel && !s.type && !s.nuit && visibles(s.id).some((t) => !coches[t.cle]));
    st.section = (nuitEnCours || pasFinie || rappelEnCours || visiblesNav.find((s) => !s.rappel) || visiblesNav[0] || {}).id;
  }
  const sec = st.section === DEMAIN ? secSoir : sections.find((s) => s.id === st.section) || {};

  const boutonsSections = visiblesNav.map((s) => {
    let ok, droite, alerte = false;
    if (s.type === "releves") {
      const f = releves.filter((r) => saisis[r.cle]).length;
      ok = releves.length > 0 && f === releves.length;
      alerte = releves.some((r) => horaire(r, saisis[r.cle]) === "retard" || (saisis[r.cle] && R.horsNorme(saisis[r.cle].valeur, r)));
      droite = ok ? "OK" : `${f}/${releves.length}`;
    } else {
      const l = visibles(s.id);
      const f = l.filter((t) => coches[t.cle]).length;
      ok = s.rappel ? rappelFini(s) : l.length > 0 && f === l.length;
      alerte = !s.rappel && l.some((t) => horaire(t, coches[t.cle]) === "retard");
      droite = ok ? "OK" : s.rappel ? "Rappel" : `${f}/${l.length}`;
    }
    const cls = s.id === st.section ? "active" : ok ? "ok" : alerte ? "alerte" : "";
    return `<button class="section ${cls}" data-section="${esc(s.id)}"><span>${esc(s.nom || "")}</span><span>${alerte && !ok ? "⚠ " : ""}${droite}</span></button>`;
  }).join("");

  // Contenu : les tâches directement, sans titre ni commentaire.
  let contenu;
  if (sec.type === "releves") contenu = vueReleves(c, releves, saisis, horaire);
  else if (st.section === DEMAIN) contenu = vueTaches(c, sec, visibles(sec.id).filter((t) => t.pourDemain), coches, horaire, true);
  else contenu = vueTaches(c, sec, visibles(sec.id), coches, horaire, false);

  const pct = prog.total ? Math.round((prog.faites / prog.total) * 100) : 0;
  const sy = texteSynchro();

  racine.innerHTML = `
  <div class="board">
    <header class="entete">
      <div class="date">
        <h1>${esc(dateLongue(st.cle))}</h1>
        <button class="equipe ${st.etat.equipe ? "" : "vide"}" data-prenom><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>${st.etat.equipe ? `<b>${esc(st.etat.equipe)}</b><span class="changer">changer</span>` : "<b>Choisir mon prénom</b>"}</button>
      </div>
      <div class="horloge">${heureCourte()}</div>
      <div class="progres"><p>${prog.faites} / ${prog.total} tâches faites</p><div class="piste"><i style="width:${pct}%"></i></div></div>
      <div class="actions-entete">
        <button class="btn-mot" data-mot><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5h16v11H9l-5 4z"/><path d="M8 9.5h8M8 12.5h5"/></svg>Laisser un mot</button>
        <button class="btn-manque" data-manque><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4h2l2.4 11h10.2L20 8H6.2"/><circle cx="9.5" cy="19.5" r="1.4"/><circle cx="16.5" cy="19.5" r="1.4"/></svg>Il manque…</button>
        <button class="btn-question" data-faq><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="12" r="9.5"/><path d="M9.5 9.3a2.6 2.6 0 015 .9c0 1.8-2.5 2.3-2.5 3.8" stroke-linecap="round"/><circle cx="12" cy="17.2" r=".6" fill="currentColor"/></svg>Questions</button>
      </div>
    </header>
    ${prog.fini ? `<div class="bravo">Bravo l’équipe, tout est fait pour aujourd’hui !</div>` : ""}
    ${rappelSoir(c, sections, visibles, coches, maintenant)}
    ${memosJour.length ? `<div class="memo"><svg class="punaise" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5h16v11H9l-5 4z"/></svg><div>${memosJour.map((m) => `<p><b>${esc(m.auteur || "Gérant")}</b>${esc(m.texte)}</p>`).join("")}</div></div>` : ""}
    <div class="corps">
      <nav>
        <div class="sections">${boutonsSections}</div>
      </nav>
      <section class="zone">
        ${contenu}
      </section>
      <div class="pied-nav"><span class="etat-synchro ${sy.cls}">${sy.txt}</span><button class="lien-gerant" data-gerant>Gérant</button></div>
    </div>
  </div>
  ${st.toast ? `<div class="toast">${esc(st.toast)}</div>` : ""}
  ${fenetre(c) || alerteGerant()}`;
}

// --- Mémo du gérant : carillon + fenêtre « J'ai lu » (le carillon revient chaque minute tant que personne n'a lu) ---
const CLE_LUS = "board:memosLus";
const lus = () => { try { return JSON.parse(localStorage.getItem(CLE_LUS)) || []; } catch { return []; } };
const nonLus = () => (st.cle ? R.memosGerantNonLus(memos(), st.cle, lus()) : []);
function alerteGerant() {
  const l = nonLus();
  if (!l.length) return "";
  return `<div class="voile"><div class="fenetre alerte-gerant">
    <div class="ag-tete"><svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8a6 6 0 0112 0c0 7 3 8 3 8H3s3-1 3-8"/><path d="M10 20a2 2 0 004 0"/></svg><h3>Message du gérant</h3></div>
    ${l.map((m) => `<p class="ag-texte">${esc(m.texte)}</p>`).join("")}
    <button class="plein ag-lu" data-memo-lu>J’ai lu</button></div></div>`;
}
function marquerLus() {
  const ids = [...new Set([...lus(), ...nonLus().map((m) => m.id)])].slice(-200);
  try { localStorage.setItem(CLE_LUS, JSON.stringify(ids)); } catch { /* rien */ }
  dessiner();
}
let audio = null, dernierSon = 0, derniersNonLus = "";
function carillon() {
  // 3 fois de suite une mélodie de 4 notes, forte et bien audible en cuisine (environ 4 secondes en tout).
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === "suspended") audio.resume();
    const t0 = audio.currentTime + 0.05;
    const notes = [[784, 0], [988, 0.28], [1175, 0.56], [1568, 0.84]];
    for (let rep = 0; rep < 3; rep++) {
      notes.forEach(([f, d]) => {
        const debut = t0 + rep * 1.4 + d;
        for (const [type, vol] of [["triangle", 0.9], ["sine", 0.5]]) {
          const o = audio.createOscillator(), g = audio.createGain();
          o.type = type; o.frequency.value = type === "sine" ? f * 2 : f;
          g.gain.setValueAtTime(0.0001, debut);
          g.gain.exponentialRampToValueAtTime(vol, debut + 0.02);
          g.gain.exponentialRampToValueAtTime(0.0001, debut + 0.9);
          o.connect(g).connect(audio.destination); o.start(debut); o.stop(debut + 0.95);
        }
      });
    }
  } catch { /* son indisponible : la fenêtre s'affiche quand même */ }
}
// Le navigateur n'autorise parfois le son qu'après un premier toucher : on le débloque dès que quelqu'un touche l'écran.
document.addEventListener("pointerdown", () => { try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); if (audio.state === "suspended") audio.resume(); } catch { /* rien */ } });
function verifierMemos() {
  const l = nonLus();
  const ids = l.map((m) => m.id).join();
  if (ids !== derniersNonLus) { derniersNonLus = ids; if (l.length) { dernierSon = 0; if (!st.fenetre) dessiner(); } }
  if (l.length && Date.now() - dernierSon >= 60000) { dernierSon = Date.now(); carillon(); }
}

// Le soir, si la mise en place pour demain n'est pas finie : un bandeau de rappel qui ouvre l'onglet.
function rappelSoir(c, sections, visibles, coches, maintenant) {
  if (st.section === "__demain") return "";
  if (sections.some((s) => R.nuitActive(s, maintenant))) return "";
  const s = sections.find((x) => R.modeSoir(x, maintenant, st.cle));
  if (!s) return "";
  const p = R.pourDemain(visibles(s.id), { coches });
  if (!p.total || p.faites === p.total) return "";
  return `<button class="rappel-soir" data-section="__demain"><b>Soirée calme ?</b> Recomplète la mise en place pour demain · ${p.faites}/${p.total}<span>Voir →</span></button>`;
}

// Tâches d'une partie, en colonnes par pôle (Cuisine | Salle). À faire en haut, faites en bas.
function vueTaches(c, sec, liste, coches, horaire, soir = false) {
  const cats = c.categories || {};
  const carte = (t) => {
    if (t.rappel) return `<div class="carte rappel" style="--cat:${esc(couleurCat(c, t.cat))}"><span class="puce"></span><span class="txt"><strong>${esc(t.nom)}</strong></span></div>`;
    const cle = soir ? R.cleSoir(t.cle) : t.cle;
    const fait = coches[cle];
    if (t.huile === "soir") {
      const v = (st.etat.huile || {})[t.friteuse];
      const seuil = Number((c.huile || {}).seuil) || 20;
      const trop = v && v.valeur > seuil;
      const txt = v ? `${String(v.valeur).replace(".", ",")} % · ${trop ? "à changer demain matin" : "bonne"} · ${v.par} ${v.heure}` : t.consigne;
      return `<div class="carte ${v ? (trop ? "huile-trop" : "faite") : ""}" style="--cat:${esc(couleurCat(c, t.cat))}">
        <button class="tap" data-tache="${esc(t.cle)}"><span class="rond pct">${v ? esc(String(v.valeur).replace(".", ",")) + "%" : "%"}</span>
        <span class="txt"><strong>${esc(t.nom)}</strong><small>${esc(txt)}</small></span></button></div>`;
    }
    const hr = soir ? "" : horaire(t, fait);
    const aprem = coches[t.cle];
    const q = t.quantite ? `${t.quantite} · ` : "";
    const detail = soir ? (fait ? `${q}Recomplété par ${fait.par} · ${fait.heure}` : `${q}${aprem ? `fait à ${aprem.heure} par ${aprem.par} · à vérifier` : "pas fait cet après-midi"}`)
      : fait ? `${q}Fait par ${fait.par} · ${fait.heure}`
      : [t.quantite, t.consigne,
          hr === "retard" ? `En retard · prévu avant ${h(t.avant)}` : t.avant ? `avant ${h(t.avant)}` : "",
          t.reportee ? "Reportée d’hier" : ""].filter(Boolean).join(" · ") || "À faire";
    return `<div class="carte ${fait ? "faite" : ""} ${t.reportee ? "reportee" : ""} ${t.changer && !fait ? "huile-changer" : ""} ${hr}" style="--cat:${esc(couleurCat(c, t.cat))}">
        <button class="tap" data-tache="${esc(cle)}" role="checkbox" aria-checked="${fait ? "true" : "false"}">
          <span class="rond">${fait ? COCHE : ""}</span>
          <span class="txt"><strong>${esc(t.nom)}</strong><small>${esc(detail)}</small></span>
        </button>
        ${t.reportee && !fait ? `<button class="ignorer" data-ignorer="${esc(t.cle)}">Ignorer</button>` : ""}
      </div>`;
  };
  const poles = [...Object.keys(cats), ""].filter((cat) => liste.some((t) => (cat ? t.cat === cat : !(t.cat in cats))));
  if (!poles.length) return `<p class="vide">Rien à faire dans cette partie aujourd’hui.</p>`;
  const colonnes = poles.map((cat) => {
    const vues = soir ? Object.fromEntries(liste.map((t) => [t.cle, coches[R.cleSoir(t.cle)]]).filter((x) => x[1])) : coches;
    const duPole = liste.filter((t) => (cat ? t.cat === cat : !(t.cat in cats)));
    const l = [...R.trierColonne(duPole.filter((t) => !t.pourDemain), { coches: vues }), ...R.trierColonne(duPole.filter((t) => t.pourDemain), { coches: vues })];
    const f = l.filter((t) => vues[t.cle]).length;
    const compte = sec.rappel ? "" : f === l.length ? "Terminé" : `${f}/${l.length}`;
    const titre = soir ? `Pour demain · ${cat || "Autres"}` : cat || "Autres";
    const avantSauces = l.filter((t) => !t.pourDemain || soir), sauces = soir ? [] : l.filter((t) => t.pourDemain);
    return `<div class="colonne" style="--cat:${esc(couleurCat(c, cat))}">
      <div class="bandeau ${soir ? "demain" : ""}"><span>${esc(titre)}</span><span>${compte}</span></div>
      ${avantSauces.map(carte).join("")}
      ${sauces.length ? `<div class="sous-bandeau">Sauces & garnitures</div>${sauces.map(carte).join("")}` : ""}</div>`;
  }).join("");
  return `<div class="colonnes n${poles.length}">${colonnes}</div>`;
}

// Relevés de températures : une ligne par appareil, une grande case par moment (Matin, Soir).
function vueReleves(c, releves, saisis, horaire) {
  if (!releves.length) return `<p class="vide">Aucun appareil à relever.</p>`;
  const appareils = [...new Map(releves.map((r) => [r.appareil, r])).values()];
  const moments = [...new Set(releves.map((r) => r.moment))];
  const lignes = appareils.map((a) => {
    const cases = moments.map((m) => {
      const r = releves.find((x) => x.appareil === a.appareil && x.moment === m);
      const s = saisis[r.cle];
      const hors = s && R.horsNorme(s.valeur, r);
      const hr = horaire(r, s);
      const cls = s ? (hors ? "hors" : "bon") : hr;
      const bas = s ? (hors ? "Hors norme : préviens le gérant" : `${s.par} · ${s.heure}`)
        : hr === "retard" ? `En retard · avant ${h(r.avant)}` : r.avant ? `Avant ${h(r.avant)}` : "À relever";
      return `<button class="case-temp ${cls}" data-temp="${esc(r.cle)}"><span class="moment">${esc(m)}</span><strong>${s ? esc(degres(s.valeur)) : "—"}</strong><small>${esc(bas)}</small></button>`;
    }).join("");
    const norme = `${a.min ?? "?"} à ${a.max ?? "?"} °C`.replace(/\./g, ",");
    return `<div class="ligne-temp" style="--cat:${esc(couleurCat(c, a.cat))}"><div class="appareil"><strong>${esc(a.nom)}</strong><small>Normal : ${esc(norme)}</small></div>${cases}</div>`;
  }).join("");
  return `<div class="releves">${lignes}</div>`;
}

// FAQ : recherche + questions dépliables, regroupées par thème.
function vueFaq() {
  const f = st.fenetre;
  const items = R.chercherFaq(((S.lire("app/faq") || {}).items) || [], f.recherche);
  const cats = [...new Set(items.map((i) => i.cat || "Autres"))];
  const liste = cats.map((cat) => `<h4>${esc(cat)}</h4>${items.filter((i) => (i.cat || "Autres") === cat).map((i) =>
    `<div class="faq-item ${f.ouverte === i.id ? "ouverte" : ""}"><button class="faq-q" data-faq-q="${esc(i.id)}"><span>${esc(i.q)}</span><span class="fleche">${f.ouverte === i.id ? "−" : "+"}</span></button>${f.ouverte === i.id ? `<p class="faq-r">${esc(i.r)}</p>` : ""}</div>`).join("")}`).join("");
  return `<div class="voile"><div class="fenetre faq">
    <div class="faq-tete"><h3>Questions fréquentes</h3><button class="annuler" data-fermer>Fermer</button></div>
    <input id="faq-recherche" class="champ" placeholder="Chercher : friteuse, gobelets, caisse…" value="${esc(f.recherche)}" autocomplete="off">
    <div class="faq-liste">${liste || `<p class="sous">Aucune réponse trouvée. Demande au gérant.</p>`}</div></div></div>`;
}

function fenetre(c) {
  const f = st.fenetre;
  if (!f) return "";
  const prenoms = (attr, sel) => (c.equipe || []).map((p) => `<button data-${attr}="${esc(p)}" class="${p === sel ? "sel" : ""}">${esc(p)}</button>`).join("");
  if (f.type === "prenom") {
    return `<div class="voile"><div class="fenetre"><h3>Qui est là ?</h3>
      <div class="prenoms">${prenoms("choix", st.etat.equipe)}</div>
      <button class="annuler" data-fermer>Annuler</button></div></div>`;
  }
  if (f.type === "mot") {
    return `<div class="voile"><div class="fenetre mot"><h3>Laisser un mot à l’équipe</h3>
      <p class="etiq">Qui écrit ?</p><div class="prenoms petits">${prenoms("auteur", f.auteur)}</div>
      <p class="etiq">Pour qui ?</p>
      <div class="choix"><button data-pour="soir" class="${f.pour === "soir" ? "active" : ""}">L’équipe de ce soir</button><button data-pour="demain" class="${f.pour === "demain" ? "active" : ""}">L’équipe de demain</button></div>
      <textarea id="mot" maxlength="280" placeholder="Ex. Plus de sauce algérienne, il reste 1 bac au frigo.">${esc(f.texte)}</textarea>
      <p class="info">${esc(f.erreur)}</p>
      <div class="actions"><button class="annuler" data-fermer>Annuler</button><button class="plein" data-publier-mot>Publier</button></div></div></div>`;
  }
  if (f.type === "manque") {
    const recents = [...new Set(S.lister("manques").sort((a, b) => b.cree - a.cree).map((m) => m.produit))].slice(0, 8);
    return `<div class="voile"><div class="fenetre mot"><h3>Il manque quelque chose ?</h3>
      <p class="etiq">Qui signale ?</p><div class="prenoms petits">${prenoms("par", f.par)}</div>
      <p class="etiq">Quoi ?</p>
      <input id="produit" class="champ" maxlength="80" placeholder="Ex. Sauce samouraï, gobelets, huile…" value="${esc(f.produit)}" autocomplete="off">
      ${recents.length ? `<div class="suggestions">${recents.map((p) => `<button data-suggestion="${esc(p)}">${esc(p)}</button>`).join("")}</div>` : ""}
      <p class="info">${esc(f.erreur)}</p>
      <div class="actions"><button class="annuler" data-fermer>Annuler</button><button class="plein" data-publier-manque>Ajouter à la liste</button></div></div></div>`;
  }
  if (f.type === "faq") return vueFaq();
  if (f.type === "huile") {
    const fr = ((c.huile || {}).friteuses || []).find((x) => x.id === f.friteuse) || {};
    const seuil = Number((c.huile || {}).seuil) || 20;
    const v = R.lirePourcentage(f.saisie);
    const trop = v !== null && v > seuil;
    const touches = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "efface", "0", "virgule"];
    const lib = { efface: "⌫", virgule: "," };
    return `<div class="voile"><div class="fenetre pave temp"><h3>Huile · ${esc(fr.nom || "")}</h3>
      <p class="sous">% de composés polaires lu sur le testeur · à changer au-dessus de ${seuil} %</p>
      <div class="affichage ${trop ? "hors" : ""}">${esc(f.saisie || "—")} <span>%</span></div>
      <p class="info ${trop ? "alerte-txt" : ""}">${trop ? "Plus de " + seuil + " % : l’équipe du matin changera l’huile." : esc(f.erreur)}</p>
      <div class="touches">${touches.map((t) => `<button data-touche-huile="${t}">${lib[t] || t}</button>`).join("")}</div>
      <div class="actions"><button class="annuler" data-fermer>Annuler</button><button class="plein" data-touche-huile="valider">Valider</button></div></div></div>`;
  }
  if (f.type === "temp") {
    const r = R.relevesDuJour(c).find((x) => x.cle === f.cle) || {};
    const v = R.lireTemperature(f.saisie);
    const avertir = v !== null && R.horsNorme(v, r);
    const touches = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "moins", "0", "virgule"];
    const libelle = { moins: "−", virgule: "," };
    return `<div class="voile"><div class="fenetre pave temp"><h3>${esc(r.nom || "")} · ${esc(r.moment || "")}</h3>
      <p class="sous">Normal : ${esc(`${r.min} à ${r.max} °C`.replace(/\./g, ","))}</p>
      <div class="affichage ${avertir ? "hors" : ""}">${esc(f.saisie || "—")} <span>°C</span></div>
      <p class="info ${avertir ? "alerte-txt" : ""}">${avertir ? "Hors norme : préviens le gérant après avoir validé." : esc(f.erreur)}</p>
      <div class="touches">${touches.map((t) => `<button data-touche-temp="${t}">${libelle[t] || t}</button>`).join("")}</div>
      <div class="actions"><button class="annuler" data-touche-temp="efface">⌫ Effacer</button><button class="annuler" data-fermer>Annuler</button><button class="plein" data-touche-temp="valider">Valider</button></div></div></div>`;
  }
  return "";
}

// Saisie clavier dans les fenêtres (gardée si l'écran se redessine)
document.addEventListener("input", (e) => {
  if (!actif || !st.fenetre) return;
  if (e.target.id === "mot") st.fenetre.texte = e.target.value;
  if (e.target.id === "produit") st.fenetre.produit = e.target.value;
  if (e.target.id === "faq-recherche") {
    st.fenetre.recherche = e.target.value;
    const tmp = document.createElement("div");
    tmp.innerHTML = vueFaq();
    racine.querySelector(".faq-liste").replaceWith(tmp.querySelector(".faq-liste")); // le champ garde le focus
  }
});

// Un seul écouteur pour tous les taps.
document.addEventListener("click", (e) => {
  if (!actif) return;
  const b = e.target.closest("button");
  if (!b) return;
  const d = b.dataset;
  if (d.section) { st.section = d.section; dessiner(); }
  else if (d.tache) taper(d.tache);
  else if (d.ignorer) changerEtat(R.ignorer(st.etat, d.ignorer));
  else if (d.temp) ouvrirTemperature(d.temp);
  else if (b.hasAttribute("data-faq")) { st.fenetre = { type: "faq", recherche: "", ouverte: null }; dessiner(); }
  else if (d.faqQ) { st.fenetre.ouverte = st.fenetre.ouverte === d.faqQ ? null : d.faqQ; dessiner(); }
  else if (d.toucheTemp) toucheTemperature(d.toucheTemp);
  else if (d.toucheHuile) toucheHuile(d.toucheHuile);
  else if (b.hasAttribute("data-prenom")) { st.apresPrenom = null; st.fenetre = { type: "prenom" }; dessiner(); }
  else if (d.choix) choisirPrenom(d.choix);
  else if (b.hasAttribute("data-fermer")) { st.apresPrenom = null; fermer(); }
  else if (b.hasAttribute("data-gerant")) ouvrirGerant();
  else if (b.hasAttribute("data-memo-lu")) marquerLus();
  else if (b.hasAttribute("data-mot")) ouvrirMot();
  else if (b.hasAttribute("data-manque")) ouvrirManque();
  else if (d.auteur) { st.fenetre.auteur = d.auteur; st.fenetre.erreur = ""; dessiner(); }
  else if (d.par) { st.fenetre.par = d.par; st.fenetre.erreur = ""; dessiner(); }
  else if (d.pour) { st.fenetre.pour = d.pour; dessiner(); }
  else if (d.suggestion) { st.fenetre.produit = d.suggestion; dessiner(); }
  else if (b.hasAttribute("data-publier-mot")) publierMot();
  else if (b.hasAttribute("data-publier-manque")) publierManque();
});
