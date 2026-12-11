// Point d'entrée.
//   Appli Android (tablette) : adresse avec ?mode=tablette -> board du jour, mode gérant par code
//   Page web (téléphone)     : sans paramètre             -> écrans du gérant après connexion
import * as S from "./stockage.js";
import { demarrerBoard, reprendreBoard, suspendreBoard } from "./board/board.js";
import { demarrerGerant, suspendreGerant } from "./gerant/gerant.js";
import { esc } from "./outils.js";

const app = document.getElementById("app");
const mode = new URLSearchParams(location.search).get("mode") === "tablette" ? "tablette" : "telephone";
document.documentElement.dataset.mode = mode;

// Contenu de départ livré avec l'appli (config/*.json). Remplacé par tout ce qui vient du serveur.
async function semerContenu() {
  for (const [chemin, fichier] of [["app/config", "config/config.json"], ["app/planning", "config/planning.json"], ["app/faq", "config/faq.json"]]) {
    try { S.semer(chemin, await (await fetch(fichier)).json()); } catch { /* fichier absent */ }
  }
}

// --- Code gérant (tablette) ---
const codeAttendu = () => { try { return localStorage.getItem("board:code") || "0000"; } catch { return "0000"; } };
let saisie = "";
function demanderCode() {
  saisie = "";
  const voile = document.createElement("div");
  voile.className = "voile";
  voile.id = "pave";
  document.body.appendChild(voile);
  dessinerPave("");
}
function dessinerPave(msg) {
  const v = document.getElementById("pave");
  v.innerHTML = `<div class="fenetre pave"><h3>Code gérant</h3>
    <div class="points">${"●".repeat(saisie.length) || "&nbsp;"}</div><p class="info">${esc(msg)}</p>
    <div class="touches">${[1, 2, 3, 4, 5, 6, 7, 8, 9, "×", 0, "OK"].map((t) => `<button data-touche="${t}">${t}</button>`).join("")}</div>
    <button class="annuler" data-touche="annuler">Annuler</button></div>`;
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-touche]");
  if (!b) return;
  e.stopPropagation();
  const t = b.dataset.touche;
  if (t === "annuler") { document.getElementById("pave").remove(); return; }
  if (t === "×") saisie = saisie.slice(0, -1);
  else if (t === "OK") {
    if (saisie === codeAttendu()) { document.getElementById("pave").remove(); versGerant(); return; }
    saisie = ""; dessinerPave("Code incorrect"); return;
  } else if (saisie.length < 8) saisie += t;
  dessinerPave("");
}, true);

function versGerant() { suspendreBoard(); demarrerGerant(app, { mode: "tablette", retour: versBoard }); }
function versBoard() { suspendreGerant(); reprendreBoard(); }

// Page iPhone : service de notifications (ne sert pas sur la tablette).
if (mode === "telephone" && "serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});

(async () => {
  await semerContenu();
  await S.demarrer(mode);
  if (mode === "tablette") demarrerBoard(app, { versGerant: demanderCode });
  else demarrerGerant(app, { mode: "telephone" });
})();
