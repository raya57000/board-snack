// Board du jour (tablette). Affiche, coche, décoche, ignore. Tout est enregistré sur la tablette d'abord.
import * as R from "../regles.js";
import * as S from "../stockage.js";
import { esc, heureCourte, dateLongue, couleurCat, idUnique } from "../outils.js";

const cheminJour = (cle) => `jours/${cle}`;
const st = { cle: null, etat: null, section: null, attentePrenom: null, memo: null, rappelsFinis: "" };
// st.memo = fenêtre "Laisser un mot" ouverte : { auteur, pour, texte, erreur }
const derniersTaps = new Map(); // anti double-tap
let racine;
let actif = false;
let ouvrirGerant = () => {};

const config = () => S.lire("app/config");
const planning = () => S.lire("app/planning");
const memos = () => S.lister("memos").filter((m) => !m.supprime);

export function demarrerBoard(el, { versGerant }) {
  racine = el;
  actif = true;
  ouvrirGerant = versGerant;
  verifierJour();
  dessiner();
  S.surChangement(() => { if (actif && !st.memo) dessiner(); }); // pas de redessin pendant qu'on écrit un mot
  setInterval(() => { if (!actif) return; majHorloge(); verifierJour(); verifierRappels(); }, 1000);
}
export function reprendreBoard() { actif = true; st.cle = null; verifierJour(); dessiner(); }
export function suspendreBoard() { actif = false; }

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
  st.attentePrenom = null;
  dessiner();
}

// À 11h, la section rappel (ouverture) passe en OK toute seule : on redessine à ce moment-là.
function verifierRappels() {
  const c = config();
  if (!c || !st.cle || st.memo) return;
  const etat = (c.sections || []).map((s) => R.rappelTermine(s, new Date(), st.cle)).join();
  if (etat === st.rappelsFinis) return;
  if (st.rappelsFinis) st.section = null; // l'ouverture se termine : on passe à la partie suivante
  st.rappelsFinis = etat;
  dessiner();
}

// --- Mot pour l'équipe : tout le monde peut en laisser un, sans code ---
function ouvrirMemo() {
  st.memo = { auteur: st.etat.equipe || "", pour: "soir", texte: "", erreur: "" };
  dessiner();
  const z = racine.querySelector("#mot");
  if (z) z.focus();
}
function publierMot() {
  const m = st.memo;
  if (!m.auteur) { m.erreur = "Choisis qui écrit."; dessiner(); return; }
  const memo = R.nouveauMemo(m.texte, m.auteur, m.pour, st.cle, Date.now());
  if (!memo) { m.erreur = "Écris ton message."; dessiner(); return; }
  S.ecrire(`memos/${idUnique()}`, memo);
  st.memo = null;
  dessiner();
}

function changerEtat(nouveau) {
  st.etat = nouveau;
  S.ecrire(cheminJour(st.cle), nouveau);
  dessiner();
}

// --- Actions ---
function taper(cleTache) {
  const maintenant = Date.now();
  if (maintenant - (derniersTaps.get(cleTache) || 0) < 600) return; // deux taps trop rapprochés = un seul
  derniersTaps.set(cleTache, maintenant);
  const dejaCochee = st.etat.coches && st.etat.coches[cleTache];
  if (!dejaCochee && !st.etat.equipe) { st.attentePrenom = cleTache; dessiner(); return; }
  changerEtat(R.basculerCoche(st.etat, cleTache, st.etat.equipe, heureCourte()));
}

function choisirPrenom(prenom) {
  let etat = { ...st.etat, equipe: prenom };
  if (typeof st.attentePrenom === "string") etat = R.basculerCoche(etat, st.attentePrenom, prenom, heureCourte());
  st.attentePrenom = null;
  changerEtat(etat);
}

// --- Affichage ---
function majHorloge() {
  const h = racine.querySelector(".horloge");
  if (h) h.textContent = heureCourte();
}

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

  const sections = c.sections || [];
  const taches = R.tachesDuJour(c, planning(), st.cle, st.etat);
  const prog = R.progression(taches, st.etat);
  const memosJour = R.memosDuJour(memos(), st.cle);
  const coches = st.etat.coches || {};
  const ign = st.etat.ignorees || {};
  const visibles = (sId) => taches.filter((t) => t.section === sId && !ign[t.cle]);

  const maintenant = new Date();
  const rappelFini = (s) => R.rappelTermine(s, maintenant, st.cle);
  // section ouverte : celle choisie ; sinon l'ouverture (rappel) avant 11h ; sinon la première pas finie
  if (!st.section || !sections.some((s) => s.id === st.section)) {
    const rappelEnCours = sections.find((s) => s.rappel && !rappelFini(s) && visibles(s.id).length);
    const pasFinie = sections.find((s) => !s.rappel && visibles(s.id).some((t) => !coches[t.cle]));
    st.section = (rappelEnCours || pasFinie || sections.find((s) => !s.rappel) || sections[0] || {}).id;
  }
  const secOuverte = sections.find((s) => s.id === st.section) || {};
  const nomSection = (s) => s.nom || "";

  const boutonsSections = sections.map((s) => {
    const l = visibles(s.id);
    const f = l.filter((t) => coches[t.cle]).length;
    const ok = s.rappel ? rappelFini(s) : l.length > 0 && f === l.length;
    const droite = ok ? "OK" : s.rappel ? "Rappel" : `${f}/${l.length}`;
    const cls = s.id === st.section ? "active" : ok ? "ok" : "";
    return `<button class="section ${cls}" data-section="${esc(s.id)}"><span>${esc(nomSection(s))}</span><span>${droite}</span></button>`;
  }).join("");

  const carte = (t) => {
    if (t.rappel) return `<div class="carte rappel" style="--cat:${esc(couleurCat(c, t.cat))}"><span class="puce"></span><span class="txt"><strong>${esc(t.nom)}</strong></span></div>`;
    const fait = coches[t.cle];
    const detail = fait ? `Fait par ${fait.par} · ${fait.heure}` : t.reportee ? "Reportée d’hier" : "À faire";
    return `<div class="carte ${fait ? "faite" : ""} ${t.reportee ? "reportee" : ""}" style="--cat:${esc(couleurCat(c, t.cat))}">
        <button class="tap" data-tache="${esc(t.cle)}" role="checkbox" aria-checked="${fait ? "true" : "false"}">
          <span class="rond">${fait ? '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>' : ""}</span>
          <span class="txt"><strong>${esc(t.nom)}</strong><small>${esc(detail)}</small></span>
        </button>
        ${t.reportee && !fait ? `<button class="ignorer" data-ignorer="${esc(t.cle)}">Ignorer</button>` : ""}
      </div>`;
  };
  // Une colonne par pôle (Cuisine, Salle…), dans l'ordre de la config, chacune avec son bandeau de couleur.
  const taches_ = visibles(st.section).sort((a, b) => Number(b.reportee) - Number(a.reportee));
  const poles = [...Object.keys(c.categories || {}), ""].filter((cat) => taches_.some((t) => (t.cat || "") === cat || (cat === "" && !(t.cat in (c.categories || {})))));
  const colonnes = poles.map((cat) => {
    const l = taches_.filter((t) => (cat ? t.cat === cat : !(t.cat in (c.categories || {}))));
    const f = l.filter((t) => coches[t.cle]).length;
    const compte = secOuverte.rappel ? "" : f === l.length ? "Terminé" : `${f}/${l.length}`;
    return `<div class="colonne" style="--cat:${esc(couleurCat(c, cat))}">
      <div class="bandeau"><span>${esc(cat || "Autres")}</span><span>${compte}</span></div>
      ${l.map(carte).join("")}</div>`;
  }).join("");
  const cartes = colonnes ? `<div class="colonnes n${poles.length}">${colonnes}</div>` : "";

  const pct = prog.total ? Math.round((prog.faites / prog.total) * 100) : 0;
  const sy = texteSynchro();

  racine.innerHTML = `
  <div class="board">
    <header class="entete">
      <div class="date">
        <h1>${esc(dateLongue(st.cle))}</h1>
        <button class="equipe" data-prenom>${st.etat.equipe ? `Équipe du jour : <b>${esc(st.etat.equipe)}</b> · changer` : "Touchez ici pour choisir votre prénom"}</button>
      </div>
      <div class="horloge">${heureCourte()}</div>
      <div class="progres"><p>${prog.faites} / ${prog.total} tâches faites</p><div class="piste"><i style="width:${pct}%"></i></div></div>
      <button class="btn-mot" data-mot>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5h16v11H9l-5 4z"/><path d="M8 9.5h8M8 12.5h5"/></svg>Laisser un mot</button>
      <button class="btn-question" disabled title="Bientôt disponible">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="12" r="9.5"/><path d="M9.5 9.3a2.6 2.6 0 015 .9c0 1.8-2.5 2.3-2.5 3.8" stroke-linecap="round"/><circle cx="12" cy="17.2" r=".6" fill="currentColor"/></svg>Questions</button>
    </header>
    ${prog.fini ? `<div class="bravo">Bravo l’équipe, tout est fait pour aujourd’hui !</div>` : ""}
    ${memosJour.length ? `<div class="memo">${memosJour.map((m) => `<p><b>${esc(m.auteur || "Gérant")}</b>${esc(m.texte)}</p>`).join("")}</div>` : ""}
    <div class="corps">
      <nav>
        <div class="sections">${boutonsSections}</div>
        <div class="pied-nav"><span class="etat-synchro ${sy.cls}">${sy.txt}</span><button class="lien-gerant" data-gerant>Gérant</button></div>
      </nav>
      <section class="zone">
        <h2>${esc(nomSection(secOuverte))}${secOuverte.rappel ? `<small class="sous-titre">${rappelFini(secOuverte) ? "Validé automatiquement" : `Rappel, rien à cocher · passe en OK à ${esc((secOuverte.jusqua || "11:00").replace(":", "h"))}`}</small>` : ""}</h2>
        ${cartes || `<p class="vide">Rien à faire dans cette partie aujourd’hui.</p>`}
      </section>
    </div>
  </div>
  ${st.attentePrenom ? `<div class="voile"><div class="fenetre">
      <h3>Qui est là ?</h3>
      <div class="prenoms">${(c.equipe || []).map((p) => `<button data-choix="${esc(p)}" class="${p === st.etat.equipe ? "sel" : ""}">${esc(p)}</button>`).join("")}</div>
      <button class="annuler" data-fermer>Annuler</button></div></div>` : ""}
  ${st.memo ? fenetreMot(c) : ""}`;
}

function fenetreMot(c) {
  const m = st.memo;
  return `<div class="voile"><div class="fenetre mot">
    <h3>Laisser un mot à l’équipe</h3>
    <p class="etiq">Qui écrit ?</p>
    <div class="prenoms petits">${(c.equipe || []).map((p) => `<button data-auteur="${esc(p)}" class="${p === m.auteur ? "sel" : ""}">${esc(p)}</button>`).join("")}</div>
    <p class="etiq">Pour qui ?</p>
    <div class="choix">
      <button data-pour="soir" class="${m.pour === "soir" ? "active" : ""}">L’équipe de ce soir</button>
      <button data-pour="demain" class="${m.pour === "demain" ? "active" : ""}">L’équipe de demain</button>
    </div>
    <textarea id="mot" maxlength="280" placeholder="Ex. Plus de sauce algérienne, il en reste 1 bac au frigo.">${esc(m.texte)}</textarea>
    <p class="info">${esc(m.erreur)}</p>
    <div class="actions"><button class="annuler" data-mot-annuler>Annuler</button><button class="plein" data-mot-publier>Publier</button></div>
  </div></div>`;
}

document.addEventListener("input", (e) => { if (actif && st.memo && e.target.id === "mot") st.memo.texte = e.target.value; });

// Un seul écouteur pour tous les taps (les cartes sont redessinées à chaque changement).
document.addEventListener("click", (e) => {
  if (!actif) return;
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.section) { st.section = b.dataset.section; dessiner(); }
  else if (b.dataset.tache) taper(b.dataset.tache);
  else if (b.dataset.ignorer) changerEtat(R.ignorer(st.etat, b.dataset.ignorer));
  else if (b.hasAttribute("data-prenom")) { st.attentePrenom = true; dessiner(); }
  else if (b.dataset.choix) choisirPrenom(b.dataset.choix);
  else if (b.hasAttribute("data-fermer")) { st.attentePrenom = null; dessiner(); }
  else if (b.hasAttribute("data-gerant")) ouvrirGerant();
  else if (b.hasAttribute("data-mot")) ouvrirMemo();
  else if (b.dataset.auteur) { st.memo.auteur = b.dataset.auteur; st.memo.erreur = ""; dessiner(); }
  else if (b.dataset.pour) { st.memo.pour = b.dataset.pour; dessiner(); }
  else if (b.hasAttribute("data-mot-publier")) publierMot();
  else if (b.hasAttribute("data-mot-annuler")) { st.memo = null; dessiner(); }
});
