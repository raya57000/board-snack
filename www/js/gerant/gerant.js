// Écrans du gérant. Deux usages :
//   - "telephone" : page web, de n'importe où, après connexion -> Aujourd'hui, Planning, Mémos, Compte
//   - "tablette"  : mode gérant protégé par un code       -> Planning, Mémos, Réglages
// Le gérant ne touche jamais aux coches : il écrit seulement planning et mémos.
import * as R from "../regles.js";
import * as S from "../stockage.js";
import * as Serveur from "../serveur.js";
import { esc, dateCourte, dateLongue, idUnique } from "../outils.js";

const st = { pole: null, onglet: null, jourSel: 1, quand: "auj", autreDate: "", brouillon: "", info: "", decalage: 0, code: "" };
let racine, mode, retour;
let actif = false;

const config = () => S.lire("app/config");
const planning = () => S.lire("app/planning") || { jours: {} };
const cleAujourdhui = () => R.cleJour(new Date(), (config() || {}).bascule);

export function demarrerGerant(el, options) {
  racine = el;
  mode = options.mode;
  retour = options.retour;
  actif = true;
  st.onglet = mode === "telephone" ? "jour" : "planning";
  st.jourSel = R.jourSemaine(cleAujourdhui());
  st.info = ""; st.decalage = 0;
  dessiner();
}
export function suspendreGerant() { actif = false; }
S.surChangement(() => { if (actif && !document.activeElement?.matches("textarea, input")) dessiner(); });

// --- Planning ---
const tachesPlanning = (j) => (planning().jours || {})[String(j)] || [];
function sauverPlanning(jours) { S.ecrire("app/planning", { ...planning(), jours }); dessiner(); }
function ajouterTache(nom) {
  nom = nom.trim();
  if (!nom) return;
  const jours = { ...(planning().jours || {}) };
  jours[st.jourSel] = [...tachesPlanning(st.jourSel), { id: idUnique(), nom, cat: poleChoisi() }];
  st.brouillon = "";
  sauverPlanning(jours);
}
const poles = () => Object.keys((config() || {}).categories || {});
const poleChoisi = () => st.pole || (config() || {}).categorieHebdo || poles()[0] || "";
const couleur = (cat) => (((config() || {}).categories || {})[cat]) || "#69717b";
function retirerTache(id) {
  const jours = { ...(planning().jours || {}) };
  jours[st.jourSel] = tachesPlanning(st.jourSel).filter((t) => t.id !== id);
  sauverPlanning(jours);
}

// --- Mémos (supprimer = marquer supprimé, pour que la suppression se synchronise aussi) ---
function dateMemo() {
  const auj = cleAujourdhui();
  if (st.quand === "auj") return auj;
  if (st.quand === "dem") return R.decalerCle(auj, 1);
  return st.autreDate;
}
function publierMemo() {
  const texte = racine.querySelector("#memo-txt").value.trim();
  const date = dateMemo();
  if (!texte || !/^\d{4}-\d{2}-\d{2}$/.test(date)) { st.info = "Écris un message et choisis une date."; dessiner(); return; }
  S.ecrire(`memos/${idUnique()}`, { date, texte, auteur: "Gérant", cree: Date.now() });
  st.brouillon = ""; st.info = "Mémo publié.";
  dessiner();
}
function supprimerMemo(id) { S.ecrire(`memos/${id}`, { ...S.lire(`memos/${id}`), supprime: true }); dessiner(); }

// --- Vues ---
function vueJour() {
  const cle = R.decalerCle(cleAujourdhui(), st.decalage);
  const c = config();
  const etat = S.lire(`jours/${cle}`);
  const nav = `<div class="nav-jour"><button class="petit" data-decal="-1">← Veille</button><strong>${esc(st.decalage === 0 ? "Aujourd’hui" : dateLongue(cle))}</strong><button class="petit" data-decal="1" ${st.decalage >= 0 ? "disabled" : ""}>Suivant →</button></div>`;
  if (!c || !etat) return `${nav}<p class="sous">La tablette n’a encore rien envoyé pour ce jour-là.</p>`;
  const taches = R.tachesDuJour(c, planning(), cle, etat);
  const prog = R.progression(taches, etat);
  const coches = etat.coches || {};
  const ign = etat.ignorees || {};
  const blocs = (c.sections || []).filter((s) => !s.rappel).map((s) => {
    const l = taches.filter((t) => t.section === s.id);
    if (!l.length) return "";
    const f = l.filter((t) => coches[t.cle]).length;
    return `<div class="recap-section"><h3><span>${esc(s.nom)}</span><span>${f}/${l.filter((t) => !ign[t.cle]).length}</span></h3>
      ${l.map((t) => {
        const fait = coches[t.cle];
        const e = ign[t.cle] ? "ignorée" : fait ? `${fait.par} · ${fait.heure}` : t.reportee ? "reportée, à faire" : "à faire";
        return `<div class="recap ${fait ? "faite" : ""} ${ign[t.cle] ? "ign" : ""}" style="--cat:${esc(couleur(t.cat))}"><span><span class="pastille">${esc(t.cat || "")}</span>${esc(t.nom)}</span><span>${esc(e)}</span></div>`;
      }).join("")}</div>`;
  }).join("");
  const maj = S.synchro.derniere ? `Mis à jour à ${S.synchro.derniere.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}` : "";
  return `${nav}<div class="resume"><b>${prog.faites} / ${prog.total}</b> tâches faites${etat.equipe ? ` · équipe : ${esc(etat.equipe)}` : ""}<small>${esc(maj)}</small></div>
    <div class="piste"><i style="width:${prog.total ? Math.round((prog.faites / prog.total) * 100) : 0}%"></i></div>${blocs}`;
}

function vuePlanning() {
  const jours = [1, 2, 3, 4, 5, 6, 7].map((j) => {
    const n = tachesPlanning(j).length;
    const nom = R.NOMS_JOURS[j];
    return `<button class="jour ${j === st.jourSel ? "active" : ""}" data-jour="${j}"><span>${nom[0].toUpperCase() + nom.slice(1)}</span><small>${n} tâche${n > 1 ? "s" : ""}</small></button>`;
  }).join("");
  const nomJour = R.NOMS_JOURS[st.jourSel];
  const lignes = tachesPlanning(st.jourSel).map((t) =>
    `<div class="ligne" style="--cat:${esc(couleur(t.cat))}"><span><span class="pastille">${esc(t.cat || "")}</span>${esc(t.nom)}</span><button class="petit" data-retirer="${esc(t.id)}">Retirer</button></div>`).join("");
  return `<h1>Planning de la semaine</h1>
    <p class="sous">Chaque tâche apparaît toute seule le jour J sur la tablette, dans la partie « Au calme ».</p>
    <div class="deux-col"><div class="liste-jours">${jours}</div>
      <div><h2>${nomJour[0].toUpperCase() + nomJour.slice(1)}</h2>
        ${lignes || `<p class="sous">Aucune tâche ce jour-là.</p>`}
        <div class="choix-pole">${poles().map((p) => `<button type="button" data-pole="${esc(p)}" style="--cat:${esc(couleur(p))}" class="${p === poleChoisi() ? "active" : ""}">${esc(p)}</button>`).join("")}</div>
        <form class="ajout" data-form="planning"><input id="nouvelle" placeholder="Nouvelle tâche pour ce jour…" value="${esc(st.brouillon)}" autocomplete="off"><button class="plein">Ajouter</button></form>
      </div></div>`;
}

function vueMemos() {
  const auj = cleAujourdhui();
  const dem = R.decalerCle(auj, 1);
  const prevus = S.lister("memos").filter((m) => !m.supprime && m.date >= auj).sort((a, b) => (a.date === b.date ? a.cree - b.cree : a.date < b.date ? -1 : 1));
  const tag = (d) => (d === auj ? "Aujourd’hui" : d === dem ? "Demain" : dateCourte(d));
  return `<h1>Laisser un mémo</h1>
    <p class="sous">Il s’affiche en haut de l’écran de l’équipe le jour choisi, puis disparaît. L’équipe peut aussi laisser des mots depuis la tablette : tu les vois ici et tu peux les supprimer.</p>
    <div class="deux-col memos-col">
      <div>
        <p class="etiq">Ton message</p>
        <textarea id="memo-txt" placeholder="Ex. Livraison à 14h, ranger les cartons au fond.">${esc(st.brouillon)}</textarea>
        <p class="etiq" style="margin-top:18px">Pour quand ?</p>
        <div class="choix">
          <button data-quand="auj" class="${st.quand === "auj" ? "active" : ""}">Aujourd’hui</button>
          <button data-quand="dem" class="${st.quand === "dem" ? "active" : ""}">Demain</button>
          <button data-quand="autre" class="${st.quand === "autre" ? "active" : ""}">Une autre date</button>
        </div>
        ${st.quand === "autre" ? `<input type="date" id="autre-date" min="${auj}" value="${esc(st.autreDate)}">` : ""}
        <button class="plein" data-publier style="width:100%">Publier le mémo</button>
      </div>
      <div><p class="etiq">Mémos prévus</p>
        ${prevus.map((m) => `<div class="memo-prevu"><div class="haut"><span><span class="tag">${esc(tag(m.date))}</span> <b class="auteur">${esc(m.auteur || "Gérant")}</b></span><button class="suppr" data-suppr="${esc(m.id)}">Supprimer</button></div><p>${esc(m.texte)}</p></div>`).join("") || `<p class="sous">Aucun mémo prévu.</p>`}
      </div></div>`;
}

// Réglages : sur la tablette (code, synchro, Android) ; sur le téléphone (compte).
function vueReglages() {
  const sy = S.synchro;
  const connexion = !sy.configure
    ? `<p class="sous">Synchronisation pas encore installée : l’appli marche entièrement sur la tablette.</p>`
    : Serveur.estConnecte()
      ? `<div class="ligne"><span>Connecté : ${esc(Serveur.emailConnecte())}<br><small class="sous">${sy.enLigne ? "Synchronisation active" : "En attente d’internet"}${sy.enAttente ? ` · ${sy.enAttente} envoi(s) en attente` : ""}</small></span><button class="petit" data-deconnexion>Se déconnecter</button></div>`
      : formulaireConnexion();
  const tablette = mode === "tablette" ? `
    <h2 style="margin-top:28px">Code gérant</h2>
    <form class="ajout" data-form="code"><input id="nouveau-code" inputmode="numeric" maxlength="8" placeholder="Nouveau code (4 chiffres ou plus)" autocomplete="off"><button class="plein">Changer</button></form>
    ${window.AndroidBoard ? `<h2 style="margin-top:28px">Tablette</h2><button class="plein" data-android>Ouvrir les réglages Android</button>` : ""}` : "";
  return `<h1>Réglages</h1><h2 style="margin-top:18px">Synchronisation</h2>${connexion}${tablette}`;
}

export function formulaireConnexion() {
  return `<form class="connexion" data-form="connexion">
    <input id="email" type="email" placeholder="E-mail" autocomplete="username" required value="${esc(st.email || "")}">
    <input id="mdp" type="password" placeholder="Mot de passe" autocomplete="current-password" required>
    <button class="plein">Se connecter</button></form>`;
}

function dessiner() {
  if (!actif) return;
  if (mode === "telephone" && (!S.synchro.configure || !Serveur.estConnecte())) {
    racine.innerHTML = `<div class="gerant etroit"><h1>Board du snack</h1>
      <p class="sous">${S.synchro.configure ? "Connecte-toi pour voir l’avancement des tâches." : "Le serveur de synchronisation n’est pas encore installé."}</p>
      ${S.synchro.configure ? formulaireConnexion() : ""}<p class="info">${esc(st.info)}</p></div>`;
    return;
  }
  const onglets = mode === "telephone"
    ? [["jour", "Aujourd’hui"], ["planning", "Planning"], ["memos", "Mémos"], ["reglages", "Compte"]]
    : [["planning", "Planning"], ["memos", "Mémos"], ["reglages", "Réglages"]];
  const vues = { jour: vueJour, planning: vuePlanning, memos: vueMemos, reglages: vueReglages };
  racine.innerHTML = `<div class="gerant">
    <nav class="onglets">${mode === "tablette" ? `<button class="retour" data-retour>← Retour au board</button>` : ""}
      ${onglets.map(([id, nom]) => `<button data-onglet="${id}" class="${st.onglet === id ? "active" : ""}">${nom}</button>`).join("")}</nav>
    ${vues[st.onglet]()}
    <p class="info">${esc(st.info)}</p></div>`;
}

async function connecter() {
  st.info = "Connexion…";
  const email = racine.querySelector("#email").value.trim();
  const mdp = racine.querySelector("#mdp").value;
  try { await Serveur.seConnecter(email, mdp); st.info = ""; S.synchroniser(); }
  catch (e) { st.info = e.message === "identifiants" ? "E-mail ou mot de passe incorrect." : "Pas de connexion internet, réessaie."; }
  dessiner();
}

// Garde le texte en cours de frappe quand la page se redessine.
document.addEventListener("input", (e) => {
  if (!actif) return;
  if (e.target.id === "memo-txt" || e.target.id === "nouvelle") st.brouillon = e.target.value;
  if (e.target.id === "autre-date") st.autreDate = e.target.value;
  if (e.target.id === "email") st.email = e.target.value;
});
document.addEventListener("submit", (e) => {
  if (!actif) return;
  e.preventDefault();
  const f = e.target.dataset.form;
  if (f === "planning") ajouterTache(racine.querySelector("#nouvelle").value);
  else if (f === "connexion") connecter();
  else if (f === "code") {
    const v = racine.querySelector("#nouveau-code").value.trim();
    if (/^\d{4,8}$/.test(v)) { try { localStorage.setItem("board:code", v); } catch { /* rien */ } st.info = "Code changé."; }
    else st.info = "Le code doit faire 4 à 8 chiffres.";
    dessiner();
  }
});
document.addEventListener("click", (e) => {
  if (!actif) return;
  const b = e.target.closest("button");
  if (!b || b.type === "submit" && b.closest("form")) return;
  if (b.dataset.onglet) { st.onglet = b.dataset.onglet; st.info = ""; st.brouillon = ""; dessiner(); }
  else if (b.dataset.pole) { st.pole = b.dataset.pole; dessiner(); }
  else if (b.dataset.jour) { st.jourSel = Number(b.dataset.jour); dessiner(); }
  else if (b.dataset.retirer) retirerTache(b.dataset.retirer);
  else if (b.dataset.quand) { st.quand = b.dataset.quand; dessiner(); }
  else if (b.hasAttribute("data-publier")) publierMemo();
  else if (b.dataset.suppr) supprimerMemo(b.dataset.suppr);
  else if (b.dataset.decal) { st.decalage = Math.min(0, st.decalage + Number(b.dataset.decal)); dessiner(); }
  else if (b.hasAttribute("data-deconnexion")) { Serveur.seDeconnecter(); S.synchroniser(); dessiner(); }
  else if (b.hasAttribute("data-android")) window.AndroidBoard.ouvrirReglages();
  else if (b.hasAttribute("data-retour")) retour();
});
