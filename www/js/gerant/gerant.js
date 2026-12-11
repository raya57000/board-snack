// Écrans du gérant. Deux usages :
//   - "telephone" : page web, de n'importe où, après connexion
//   - "tablette"  : mode gérant protégé par un code
// Onglets : Bilan, Courses, Températures, Planning, Mémos, Réglages/Compte.
// Le gérant ne touche jamais aux coches : il écrit planning, mémos et liste de courses.
import * as R from "../regles.js";
import * as S from "../stockage.js";
import * as Serveur from "../serveur.js";
import { esc, dateCourte, dateLongue, idUnique } from "../outils.js";

const st = { faqQ: "", faqR: "", faqCat: "", faqEdit: null, pole: null, avant: "", produit: "", onglet: null, jourSel: 1, demain: false, quantite: "", quand: "auj", autreDate: "", brouillon: "", info: "", decalage: 0, code: "" };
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
  st.onglet = "bilan";
  st.jourSel = R.jourSemaine(cleAujourdhui());
  st.info = ""; st.decalage = 0;
  if (mode === "telephone" && "serviceWorker" in navigator) verifierAbonnement().then(() => { if (st.onglet === "reglages") dessiner(); });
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
  const t = { id: idUnique(), nom, cat: poleChoisi() };
  if (/^\d{2}:\d{2}$/.test(st.avant)) t.avant = st.avant;
  jours[st.jourSel] = [...tachesPlanning(st.jourSel), t];
  st.brouillon = ""; st.avant = "";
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

// --- Listes de tous les jours (Ouverture, Mise en place, Fermeture, Ménage de nuit) ---
const LISTES = ["ouverture", "miseenplace", "fermeture", "menage"];
const sectionsListes = () => ((config() || {}).sections || []).filter((x) => LISTES.includes(x.id));
const estListe = () => typeof st.jourSel === "string";
const sectionChoisie = () => sectionsListes().find((x) => x.id === st.jourSel);
function sauverSection(id, taches) {
  const c = config();
  S.ecrire("app/config", { ...c, sections: c.sections.map((x) => (x.id === id ? { ...x, taches } : x)) });
  dessiner();
}
function ajouterTacheListe(nom) {
  nom = nom.trim();
  const sec = sectionChoisie();
  if (!nom || !sec) return;
  const t = { id: idUnique(), nom, cat: poleChoisi() };
  if (/^\d{2}:\d{2}$/.test(st.avant)) t.avant = st.avant;
  if (sec.soir && st.demain) { t.pourDemain = true; delete t.avant; if (st.quantite.trim()) t.quantite = st.quantite.trim(); }
  st.brouillon = ""; st.avant = ""; st.quantite = "";
  sauverSection(sec.id, [...(sec.taches || []), t]);
}
function retirerTacheListe(id) {
  const sec = sectionChoisie();
  if (sec) sauverSection(sec.id, (sec.taches || []).filter((t) => t.id !== id));
}

// Retirer une tâche de tous les jours : 2e appui pour confirmer (pas de fenêtre du navigateur).
function confirmerRetrait(b) {
  if (b.dataset.confirme) return true;
  b.dataset.confirme = "1"; b.textContent = "Sûr ?"; b.classList.add("rouge");
  setTimeout(() => { if (b.isConnected) { delete b.dataset.confirme; b.textContent = "Retirer"; b.classList.remove("rouge"); } }, 3000);
  return false;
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
// --- Bilan d'une journée ---
function navJour(cle) {
  return `<div class="nav-jour"><button class="petit" data-decal="-1">← Veille</button><strong>${esc(st.decalage === 0 ? "Aujourd’hui" : dateLongue(cle))}</strong><button class="petit" data-decal="1" ${st.decalage >= 0 ? "disabled" : ""}>Suivant →</button></div>`;
}
const couleur_ = (cat) => (((config() || {}).categories || {})[cat]) || "#69717b";
const pastille = (cat) => `<span class="pastille" style="--cat:${esc(couleur_(cat))}">${esc(cat || "")}</span>`;
const deg = (v) => `${String(v).replace(".", ",")} °C`;

function vueBilan() {
  const cle = R.decalerCle(cleAujourdhui(), st.decalage);
  const c = config();
  const etat = S.lire(`jours/${cle}`);
  if (!c || !etat) return `${navJour(cle)}<p class="sous">La tablette n’a encore rien envoyé pour ce jour-là.</p>`;
  const b = R.bilan(c, planning(), cle, etat);
  const pct = b.prog.total ? Math.round((b.prog.faites / b.prog.total) * 100) : 0;
  const nomSec = (id) => ((c.sections || []).find((x) => x.id === id) || {}).nom || "";
  const tp = b.temperatures;
  const maj = S.synchro.derniere && mode === "telephone" ? `Mis à jour à ${S.synchro.derniere.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}` : "";
  const tuiles = `<div class="tuiles">
    <div class="tuile"><b>${pct} %</b><span>${b.prog.faites} / ${b.prog.total} faites</span></div>
    <div class="tuile ${b.nonFaites.length ? "orange" : "vert"}"><b>${b.nonFaites.length}</b><span>pas faite${b.nonFaites.length > 1 ? "s" : ""}</span></div>
    <div class="tuile ${tp.horsNorme.length ? "rouge" : tp.manquants.length ? "orange" : "vert"}"><b>${tp.horsNorme.length ? tp.horsNorme.length + " ⚠" : tp.saisis.length + "/" + (tp.saisis.length + tp.manquants.length)}</b><span>${tp.horsNorme.length ? "température(s) hors norme" : "températures relevées"}</span></div>
  </div>`;
  const pasFait = b.nonFaites.length
    ? b.nonFaites.map((t) => `<div class="recap"><span>${pastille(t.cat)}${esc(t.nom)}</span><span>${esc(nomSec(t.section))}${t.avant ? ` · avant ${esc(t.avant.replace(":", "h"))}` : ""}</span></div>`).join("")
    : `<p class="sous">Tout a été fait.</p>`;
  const alertesTemp = [
    ...tp.horsNorme.map((r) => `<div class="recap rouge"><span>${esc(r.nom)} · ${esc(r.moment)} : <b>${esc(deg(r.valeur))}</b></span><span>${esc(r.par)} · ${esc(r.heure)}</span></div>`),
    ...tp.manquants.map((r) => `<div class="recap"><span>${esc(r.nom)} · ${esc(r.moment)}</span><span>pas relevé</span></div>`),
  ].join("");
  const qui = Object.entries(b.parPersonne).sort((x, y) => y[1] - x[1]).map(([p, n]) => `<span class="puce-qui">${esc(p)} <b>${n}</b></span>`).join("") || `<p class="sous">Personne n’a encore coché.</p>`;
  return `${navJour(cle)}${maj ? `<p class="sous">${esc(maj)}</p>` : ""}${tuiles}
    <div class="piste"><i style="width:${pct}%"></i></div>
    <div class="deux-col bilan-col">
      <div><h2>Pas fait</h2>${pasFait}${b.ignorees.length ? `<h2 class="espace">Ignorées</h2>${b.ignorees.map((t) => `<div class="recap ign"><span>${esc(t.nom)}</span><span>${esc(nomSec(t.section))}</span></div>`).join("")}` : ""}</div>
      <div><h2>Températures</h2>${alertesTemp || `<p class="sous">Toutes relevées et dans les normes.</p>`}
        ${b.menage.total ? `<h2 class="espace">Ménage de nuit : ${b.menage.faites}/${b.menage.total}</h2>${b.menage.nonFaites.map((t) => `<div class="recap"><span>${pastille(t.cat)}${esc(t.nom)}</span><span>pas fait</span></div>`).join("") || `<p class="sous">Tout est fait.</p>`}` : ""}
        ${vueMiseEnPlace(c, cle, etat)}
        ${vueHuile(c, etat)}
        <h2 class="espace">Qui a fait quoi</h2><div class="qui">${qui}</div></div>
    </div>`;
}

// Mise en place : faite l'après-midi ? recomplétée le soir pour demain ?
function vueMiseEnPlace(c, cle, etat) {
  const sec = (c.sections || []).find((x) => x.soir);
  if (!sec) return "";
  const l = R.tachesDuJour(c, planning(), cle, etat).filter((t) => t.section === sec.id && t.pourDemain);
  if (!l.length) return "";
  const coches = etat.coches || {};
  const p = R.pourDemain(l, etat);
  const lignes = l.map((t) => {
    const a = coches[t.cle], sr = coches[R.cleSoir(t.cle)];
    const txt = `${a ? `fait ${a.heure}` : "pas fait"} · ${sr ? `recomplété ${sr.heure} (${sr.par})` : "pas recomplété"}`;
    return `<div class="recap ${sr ? "faite" : ""}"><span>${esc(t.nom)}${t.quantite ? ` <small class="sous">${esc(t.quantite)}</small>` : ""}</span><span>${esc(txt)}</span></div>`;
  }).join("");
  return `<h2 class="espace">Mise en place pour demain : ${p.faites}/${p.total}</h2>${lignes}`;
}

// Huile : test du soir de chaque friteuse
function vueHuile(c, etat) {
  const h = c.huile;
  if (!h) return "";
  const seuil = Number(h.seuil) || 20;
  const lignes = (h.friteuses || []).map((f) => {
    const v = (etat.huile || {})[f.id];
    const trop = v && v.valeur > seuil;
    return `<div class="recap ${v ? (trop ? "rouge" : "faite") : ""}"><span>${esc(f.nom)}</span><span>${v ? `${esc(String(v.valeur).replace(".", ","))} % · ${trop ? "à changer" : "bonne"} · ${esc(v.par)}` : "pas testée"}</span></div>`;
  }).join("");
  return `<h2 class="espace">Huile (test du soir)</h2>${lignes}`;
}

// --- Liste de courses ("Il manque…") ---
function vueCourses() {
  const tous = S.lister("manques").filter((m) => !m.supprime);
  const aAcheter = tous.filter((m) => !m.achete).sort((a, b) => b.cree - a.cree);
  const limite = R.decalerCle(cleAujourdhui(), -7);
  const achetes = tous.filter((m) => m.achete && m.date >= limite).sort((a, b) => (b.acheteLe || 0) - (a.acheteLe || 0));
  const ligne = (m) => `<div class="ligne"><span>${esc(m.produit)}<br><small class="sous">${esc(m.par)} · ${esc(dateCourte(m.date))}</small></span><button class="petit vert" data-achete="${esc(m.id)}">Acheté ✓</button></div>`;
  return `<h1>Liste de courses</h1>
    <p class="sous">Ce que l’équipe a signalé avec le bouton « Il manque… » de la tablette.</p>
    <form class="ajout" data-form="course" style="margin-bottom:18px"><input id="produit-g" placeholder="Ajouter toi-même un produit…" value="${esc(st.produit)}" autocomplete="off"><button class="plein">Ajouter</button></form>
    ${aAcheter.map(ligne).join("") || `<p class="sous">Rien à acheter pour l’instant.</p>`}
    ${achetes.length ? `<h2 class="espace">Achetés ces 7 derniers jours</h2>${achetes.map((m) => `<div class="recap faite"><span>${esc(m.produit)}</span><span>${esc(m.par)} · ${esc(dateCourte(m.date))}</span></div>`).join("")}` : ""}`;
}
function marquerAchete(id) { S.ecrire(`manques/${id}`, { ...S.lire(`manques/${id}`), achete: true, acheteLe: Date.now() }); dessiner(); }
function ajouterCourse() {
  const m = R.nouveauManque(st.produit, "Gérant", cleAujourdhui(), Date.now());
  if (!m) return;
  S.ecrire(`manques/${idUnique()}`, m);
  st.produit = "";
  dessiner();
}

// --- Registre des températures (à montrer en cas de contrôle) ---
function vueTemperatures() {
  const c = config();
  const releves = R.relevesDuJour(c);
  if (!releves.length) return `<h1>Températures</h1><p class="sous">Aucun appareil configuré.</p>`;
  const jours = S.lister("jours").filter((j) => j.releves && Object.keys(j.releves).length).sort((a, b) => (a.id < b.id ? 1 : -1)).slice(0, 30);
  const blocs = jours.map((j) => {
    const lignes = releves.map((r) => {
      const v = j.releves[r.cle];
      if (!v) return `<tr><td>${esc(r.nom)}</td><td>${esc(r.moment)}</td><td class="manque">—</td><td></td></tr>`;
      const hors = R.horsNorme(v.valeur, r);
      return `<tr class="${hors ? "hors" : ""}"><td>${esc(r.nom)}</td><td>${esc(r.moment)}</td><td class="num">${esc(deg(v.valeur))}${hors ? " ⚠" : ""}</td><td>${esc(v.par)} · ${esc(v.heure)}</td></tr>`;
    }).join("");
    return `<h2 class="espace">${esc(dateLongue(j.id))}</h2><table class="registre stack"><thead><tr><th>Appareil</th><th>Moment</th><th>Température</th><th>Relevé par</th></tr></thead><tbody>${lignes}</tbody></table>`;
  }).join("");
  const normes = [...new Map(releves.map((r) => [r.appareil, r])).values()].map((r) => `${r.nom} : ${r.min} à ${r.max} °C`.replace(/\./g, ",")).join(" · ");
  return `<h1>Registre des températures</h1><p class="sous">Les 30 derniers jours relevés. Normes : ${esc(normes)}</p>${blocs || `<p class="sous">Aucun relevé pour l’instant.</p>`}`;
}

function ligneTache(t, attr) {
  const quand = t.creneaux ? `avant ${t.creneaux.map((h) => h.replace(":", "h")).join(", ")}` : t.avant ? `avant ${t.avant.replace(":", "h")}` : "";
  return `<div class="ligne" style="--cat:${esc(couleur(t.cat))}"><span><span class="pastille">${esc(t.cat || "")}</span>${esc(t.nom)}${t.quantite ? ` <small class="avant">${esc(t.quantite)}</small>` : ""}${quand ? ` <small class="avant">${esc(quand)}</small>` : ""}</span><button class="petit" ${attr}="${esc(t.id)}">Retirer</button></div>`;
}
function vuePlanning() {
  const jours = [1, 2, 3, 4, 5, 6, 7].map((j) => {
    const n = tachesPlanning(j).length;
    const nom = R.NOMS_JOURS[j];
    return `<button class="jour ${j === st.jourSel ? "active" : ""}" data-jour="${j}"><span>${nom[0].toUpperCase() + nom.slice(1)}</span><small>${n} tâche${n > 1 ? "s" : ""}</small></button>`;
  }).join("");
  const listes = sectionsListes().map((x) => {
    const n = (x.taches || []).length;
    return `<button class="jour ${x.id === st.jourSel ? "active" : ""}" data-liste="${esc(x.id)}"><span>${esc(x.nom)}</span><small>${n} tâche${n > 1 ? "s" : ""}</small></button>`;
  }).join("");
  const choixPole = `<div class="choix-pole">${poles().map((p) => `<button type="button" data-pole="${esc(p)}" style="--cat:${esc(couleur(p))}" class="${p === poleChoisi() ? "active" : ""}">${esc(p)}</button>`).join("")}</div>`;
  const heure = `<label class="champ-heure">Avant<input id="avant" type="time" value="${esc(st.avant)}"></label>`;
  let droite;
  const sec = estListe() && sectionChoisie();
  if (sec) {
    const taches = sec.taches || [];
    const demain = taches.filter((t) => t.pourDemain), autres = taches.filter((t) => !t.pourDemain);
    const bloc = (l) => l.map((t) => ligneTache(t, "data-retirer-liste")).join("") || `<p class="sous">Aucune tâche.</p>`;
    const choixType = sec.soir ? `<div class="choix-pole"><button type="button" data-demain="0" style="--cat:#3b4650" class="${!st.demain ? "active" : ""}">Tâche de l’après-midi</button><button type="button" data-demain="1" style="--cat:#3b4650" class="${st.demain ? "active" : ""}">Sauce / garniture pour demain</button></div>` : "";
    const champs = sec.soir && st.demain
      ? `<input id="quantite" placeholder="Quantité (ex. 3 d’avance)" value="${esc(st.quantite)}" autocomplete="off">`
      : sec.rappel ? "" : heure;
    droite = `<h2>${esc(sec.nom)} · tous les jours</h2>
      <div class="ajout-liste">${choixType}${choixPole}
      <form class="ajout" data-form="liste"><input id="nouvelle" placeholder="Nouvelle tâche…" value="${esc(st.brouillon)}" autocomplete="off">${champs}<button class="plein">Ajouter</button></form>
      <p class="sous">La tâche apparaît tout de suite sur la tablette, tous les jours.</p></div>
      ${sec.soir ? `<h3 class="espace">À faire l’après-midi</h3>${bloc(autres)}<h3 class="espace">Sauces & garnitures (le soir, pour demain)</h3>${bloc(demain)}` : bloc(autres)}`;
  } else {
    const nomJour = R.NOMS_JOURS[st.jourSel];
    const lignes = tachesPlanning(st.jourSel).map((t) => ligneTache(t, "data-retirer")).join("");
    droite = `<h2>${nomJour[0].toUpperCase() + nomJour.slice(1)} · Tâches du jour</h2>
        ${lignes || `<p class="sous">Aucune tâche ce jour-là.</p>`}
        ${choixPole}
        <form class="ajout" data-form="planning"><input id="nouvelle" placeholder="Nouvelle tâche pour ce jour…" value="${esc(st.brouillon)}" autocomplete="off">${heure}<button class="plein">Ajouter</button></form>
        <p class="sous">L’heure est facultative : la tâche devient orange 30 min avant, puis rouge si elle n’est pas faite.</p>`;
  }
  return `<h1>Tâches</h1>
    <p class="sous">« Tâches du jour » : un jour précis de la semaine. Les listes du bas : tous les jours.</p>
    <div class="deux-col"><div class="liste-jours"><h3>Tâches du jour</h3>${jours}<h3 class="espace">Tous les jours</h3>${listes}</div>
      <div>${droite}</div></div>`;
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
  return `<h1>Réglages</h1><h2 style="margin-top:18px">Synchronisation</h2>${connexion}${tablette}${mode === "telephone" ? vueNotifications() : ""}`;
}

// --- Notification du bilan de fin de journée (iPhone) ---
function urlBase64VersOctets(b64) {
  const s = atob((b64 + "=".repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}
function etatNotifications() {
  const installe = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return installe ? "impossible" : "installer";
  if (Notification.permission === "denied") return "refusee";
  return Notification.permission === "granted" && st.abonne ? "active" : "inactive";
}
function vueNotifications() {
  const e = etatNotifications();
  const texte = {
    installer: "Pour recevoir le bilan, ajoute d’abord cette page à l’écran d’accueil (Safari > Partager > Sur l’écran d’accueil), puis ouvre-la depuis l’icône « Board ».",
    impossible: "Ce téléphone ne permet pas les notifications (iOS 16.4 minimum).",
    refusee: "Les notifications sont bloquées. Va dans Réglages de l’iPhone > Notifications > Board, et autorise-les.",
    inactive: "Reçois le bilan de fin de journée : dès que la fermeture est finie, ou à 0h30 au plus tard.",
    active: "Activée sur ce téléphone. Tu recevras le bilan chaque soir.",
  }[e];
  return `<h2 class="espace">Notification du bilan</h2><p class="sous">${esc(texte)}</p>
    ${e === "inactive" ? `<button class="plein" data-notif-activer>Activer la notification</button>` : ""}
    ${e === "active" ? `<button class="plein" data-notif-essai>Envoyer une notification d’essai</button>` : ""}`;
}
async function activerNotifications() {
  st.info = "Activation…"; dessiner();
  try {
    if ((await Notification.requestPermission()) !== "granted") { st.info = "Notifications refusées."; dessiner(); return; }
    const reg = await navigator.serviceWorker.ready;
    const { publique } = await Serveur.appelerFonction("bilan", "cle");
    let abo = await reg.pushManager.getSubscription();
    if (abo && !memeCle(abo, publique)) { await abo.unsubscribe(); abo = null; } // ancienne clé : on se réinscrit
    if (!abo) abo = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64VersOctets(publique) });
    await Serveur.enregistrerAbonnement(abo);
    st.abonne = true; st.info = "Notification du bilan activée.";
  } catch (e) { st.info = "Activation impossible : vérifie ta connexion internet et réessaie."; }
  dessiner();
}
function memeCle(abo, publique) {
  const k = abo.options && abo.options.applicationServerKey;
  if (!k) return true; // le téléphone ne dit pas sa clé : on lui fait confiance
  const a = new Uint8Array(k), b = urlBase64VersOctets(publique);
  return a.length === b.length && a.every((x, i) => x === b[i]);
}
async function verifierAbonnement() {
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const abo = reg && (await reg.pushManager.getSubscription());
    st.abonne = !!abo;
    if (abo) { // abonnement fait avec une ancienne clé du serveur : il faut réactiver
      try { const { publique } = await Serveur.appelerFonction("bilan", "cle"); if (!memeCle(abo, publique)) st.abonne = false; } catch { /* hors ligne */ }
    }
  } catch { st.abonne = false; }
}

export function formulaireConnexion() {
  return `<form class="connexion" data-form="connexion">
    <input id="email" type="email" placeholder="E-mail" autocomplete="username" required value="${esc(st.email || "")}">
    <input id="mdp" type="password" placeholder="Mot de passe" autocomplete="current-password" required>
    <button class="plein">Se connecter</button></form>`;
}

// --- FAQ : le gérant écrit les questions / réponses affichées par le bouton « Questions » ---
const faq = () => (S.lire("app/faq") || { items: [] });
function vueFaqGerant() {
  const items = faq().items || [];
  const cats = [...new Set(items.map((i) => i.cat).filter(Boolean))];
  const edit = st.faqEdit ? items.find((i) => i.id === st.faqEdit) : null;
  const liste = items.map((i) => `<div class="ligne faq-g"><span><small class="sous">${esc(i.cat || "Autres")}</small><br>${esc(i.q)}<br><small class="sous">${esc(i.r)}</small></span>
    <span class="faq-g-btn"><button class="petit" data-faq-edit="${esc(i.id)}">Modifier</button><button class="petit" data-faq-suppr="${esc(i.id)}">Supprimer</button></span></div>`).join("");
  return `<h1>Questions fréquentes</h1>
    <p class="sous">Ce que l’équipe voit en touchant « Questions » sur la tablette. Les réponses marquées « Exemple à remplacer » sont à réécrire.</p>
    <div class="deux-col memos-col">
      <div>${liste || `<p class="sous">Aucune question pour l’instant.</p>`}</div>
      <form class="faq-form" data-form="faq">
        <p class="etiq">${edit ? "Modifier la question" : "Nouvelle question"}</p>
        <input id="faq-cat" class="champ" list="faq-cats" placeholder="Thème (ex. Matériel, Caisse, Produits)" value="${esc(st.faqCat)}" autocomplete="off">
        <datalist id="faq-cats">${cats.map((c) => `<option value="${esc(c)}">`).join("")}</datalist>
        <input id="faq-q" class="champ" placeholder="La question" value="${esc(st.faqQ)}" autocomplete="off">
        <textarea id="faq-r" placeholder="La réponse, avec les étapes à suivre">${esc(st.faqR)}</textarea>
        <div class="actions">${edit ? `<button type="button" class="annuler" data-faq-annuler>Annuler</button>` : ""}<button class="plein">${edit ? "Enregistrer" : "Ajouter"}</button></div>
      </form></div>`;
}
function enregistrerFaq() {
  const q = st.faqQ.trim(), r = st.faqR.trim();
  if (!q || !r) { st.info = "Écris la question et la réponse."; dessiner(); return; }
  const items = [...(faq().items || [])];
  const i = { id: st.faqEdit || idUnique(), cat: st.faqCat.trim(), q, r };
  const k = items.findIndex((x) => x.id === i.id);
  if (k >= 0) items[k] = i; else items.push(i);
  S.ecrire("app/faq", { items });
  st.faqQ = st.faqR = st.faqCat = ""; st.faqEdit = null; st.info = "Question enregistrée.";
  dessiner();
}

function dessiner() {
  if (!actif) return;
  if (mode === "telephone" && (!S.synchro.configure || !Serveur.estConnecte())) {
    racine.innerHTML = `<div class="gerant etroit"><h1>Board du snack</h1>
      <p class="sous">${S.synchro.configure ? "Connecte-toi pour voir l’avancement des tâches." : "Le serveur de synchronisation n’est pas encore installé."}</p>
      ${S.synchro.configure ? formulaireConnexion() : ""}<p class="info">${esc(st.info)}</p></div>`;
    return;
  }
  const nbCourses = S.lister("manques").filter((m) => !m.achete && !m.supprime).length;
  const onglets = [["bilan", "Bilan"], ["courses", `Courses${nbCourses ? ` (${nbCourses})` : ""}`], ["temperatures", "Températures"],
    ["planning", "Tâches"], ["memos", "Mémos"], ["faq", "FAQ"], ["reglages", mode === "telephone" ? "Compte" : "Réglages"]];
  const vues = { bilan: vueBilan, courses: vueCourses, temperatures: vueTemperatures, planning: vuePlanning, memos: vueMemos, faq: vueFaqGerant, reglages: vueReglages };
  racine.innerHTML = `<div class="gerant">
    <nav class="onglets">${mode === "tablette" ? `<button class="retour" data-retour>← Retour au board</button>` : ""}
      ${onglets.map(([id, nom]) => `<button data-onglet="${id}" class="${st.onglet === id ? "active" : ""}">${nom}</button>`).join("")}</nav>
    ${vues[st.onglet]()}
    <p class="info">${esc(st.info)}</p></div>`;
  // Sur téléphone, les tableaux s'empilent : chaque case reçoit le nom de sa colonne.
  for (const t of racine.querySelectorAll("table.stack")) {
    const noms = [...t.querySelectorAll("thead th")].map((th) => th.textContent);
    for (const tr of t.querySelectorAll("tbody tr")) [...tr.children].forEach((td, k) => { td.dataset.l = noms[k] || ""; });
  }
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
  if (e.target.id === "avant") st.avant = e.target.value;
  if (e.target.id === "quantite") st.quantite = e.target.value;
  if (e.target.id === "faq-q") st.faqQ = e.target.value;
  if (e.target.id === "faq-r") st.faqR = e.target.value;
  if (e.target.id === "faq-cat") st.faqCat = e.target.value;
  if (e.target.id === "produit-g") st.produit = e.target.value;
});
document.addEventListener("submit", (e) => {
  if (!actif) return;
  e.preventDefault();
  const f = e.target.dataset.form;
  if (f === "planning") ajouterTache(racine.querySelector("#nouvelle").value);
  else if (f === "liste") ajouterTacheListe(racine.querySelector("#nouvelle").value);
  else if (f === "course") ajouterCourse();
  else if (f === "faq") enregistrerFaq();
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
  else if (b.dataset.liste) { st.jourSel = b.dataset.liste; st.demain = false; dessiner(); }
  else if (b.dataset.demain) { st.demain = b.dataset.demain === "1"; dessiner(); }
  else if (b.dataset.retirerListe) { if (confirmerRetrait(b)) retirerTacheListe(b.dataset.retirerListe); }
  else if (b.dataset.retirer) retirerTache(b.dataset.retirer);
  else if (b.dataset.achete) marquerAchete(b.dataset.achete);
  else if (b.dataset.faqEdit) { const i = (faq().items || []).find((x) => x.id === b.dataset.faqEdit); if (i) { st.faqEdit = i.id; st.faqQ = i.q; st.faqR = i.r; st.faqCat = i.cat || ""; dessiner(); } }
  else if (b.dataset.faqSuppr) { S.ecrire("app/faq", { items: (faq().items || []).filter((x) => x.id !== b.dataset.faqSuppr) }); dessiner(); }
  else if (b.hasAttribute("data-faq-annuler")) { st.faqEdit = null; st.faqQ = st.faqR = st.faqCat = ""; dessiner(); }
  else if (b.dataset.quand) { st.quand = b.dataset.quand; dessiner(); }
  else if (b.hasAttribute("data-publier")) publierMemo();
  else if (b.dataset.suppr) supprimerMemo(b.dataset.suppr);
  else if (b.dataset.decal) { st.decalage = Math.min(0, st.decalage + Number(b.dataset.decal)); dessiner(); }
  else if (b.hasAttribute("data-notif-activer")) activerNotifications();
  else if (b.hasAttribute("data-notif-essai")) { st.info = "Envoi…"; dessiner(); Serveur.appelerFonction("bilan", "essai").then((r) => { st.info = r.envoyees ? "Notification d’essai envoyée." : "Aucun téléphone abonné."; dessiner(); }).catch(() => { st.info = "Envoi impossible : vérifie ta connexion."; dessiner(); }); }
  else if (b.hasAttribute("data-deconnexion")) { Serveur.seDeconnecter(); S.synchroniser(); dessiner(); }
  else if (b.hasAttribute("data-android")) window.AndroidBoard.ouvrirReglages();
  else if (b.hasAttribute("data-retour")) retour();
});
