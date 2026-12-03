// Board du jour (tablette). Affiche, coche, décoche, ignore. Tout est enregistré sur la tablette d'abord.
import * as R from "../regles.js";
import * as S from "../stockage.js";
import { esc, heureCourte, dateLongue, couleurCat } from "../outils.js";

const cheminJour = (cle) => `jours/${cle}`;
const st = { cle: null, etat: null, section: null, attentePrenom: null };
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
  S.surChangement(() => { if (actif) dessiner(); });
  setInterval(() => { if (!actif) return; majHorloge(); verifierJour(); }, 1000);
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

  // section ouverte : celle choisie, sinon la première pas finie
  if (!st.section || !sections.some((s) => s.id === st.section)) {
    const pasFinie = sections.find((s) => visibles(s.id).some((t) => !coches[t.cle]));
    st.section = (pasFinie || sections[0] || {}).id;
  }
  const secOuverte = sections.find((s) => s.id === st.section) || {};
  const nomSection = (s) => (s.hebdo ? `${s.nom} · ${R.NOMS_JOURS[R.jourSemaine(st.cle)]}` : s.nom || "");

  const boutonsSections = sections.map((s) => {
    const l = visibles(s.id);
    const f = l.filter((t) => coches[t.cle]).length;
    const ok = l.length > 0 && f === l.length;
    const cls = s.id === st.section ? "active" : ok ? "ok" : "";
    return `<button class="section ${cls}" data-section="${esc(s.id)}"><span>${esc(nomSection(s))}</span><span>${ok ? "OK" : `${f}/${l.length}`}</span></button>`;
  }).join("");

  const carte = (t) => {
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
    return `<div class="colonne" style="--cat:${esc(couleurCat(c, cat))}">
      <div class="bandeau"><span>${esc(cat || "Autres")}</span><span>${f === l.length ? "Terminé" : `${f}/${l.length}`}</span></div>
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
      <button class="btn-question" disabled title="Bientôt disponible">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="12" r="9.5"/><path d="M9.5 9.3a2.6 2.6 0 015 .9c0 1.8-2.5 2.3-2.5 3.8" stroke-linecap="round"/><circle cx="12" cy="17.2" r=".6" fill="currentColor"/></svg>Questions</button>
    </header>
    ${prog.fini ? `<div class="bravo">Bravo l’équipe, tout est fait pour aujourd’hui !</div>` : ""}
    ${memosJour.length ? `<div class="memo">${memosJour.map((m) => `<p><b>Mémo</b>${esc(m.texte)}</p>`).join("")}</div>` : ""}
    <div class="corps">
      <nav>
        <div class="sections">${boutonsSections}</div>
        <div class="pied-nav"><span class="etat-synchro ${sy.cls}">${sy.txt}</span><button class="lien-gerant" data-gerant>Gérant</button></div>
      </nav>
      <section class="zone">
        <h2>${esc(nomSection(secOuverte))}</h2>
        ${cartes || `<p class="vide">Rien à faire dans cette partie aujourd’hui.</p>`}
      </section>
    </div>
  </div>
  ${st.attentePrenom ? `<div class="voile"><div class="fenetre">
      <h3>Qui est là ?</h3>
      <div class="prenoms">${(c.equipe || []).map((p) => `<button data-choix="${esc(p)}" class="${p === st.etat.equipe ? "sel" : ""}">${esc(p)}</button>`).join("")}</div>
      <button class="annuler" data-fermer>Annuler</button></div></div>` : ""}`;
}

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
});
