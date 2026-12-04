// Tests des règles : lancer avec `node --test tests/`
import test from "node:test";
import assert from "node:assert/strict";
import * as R from "../www/js/regles.js";

const config = {
  sections: [
    { id: "ouv", nom: "Ouverture", taches: [{ id: "a", nom: "Allumer", cat: "Cuisine" }] },
    { id: "calme", nom: "Au calme", hebdo: true, taches: [] },
  ],
};
const planning = { jours: { "3": [{ id: "h1", nom: "Hotte", cat: "Cuisine" }], "4": [{ id: "h2", nom: "Frigo", cat: "Salle" }] } };
// 2026-12-02 = mercredi (3), 2026-12-03 = jeudi (4)

test("bascule à minuit", () => {
  assert.equal(R.cleJour(new Date(2026, 11, 3, 23, 59), "00:00"), "2026-12-03");
  assert.equal(R.cleJour(new Date(2026, 11, 4, 0, 0), "00:00"), "2026-12-04");
});

test("bascule à 3h : 1h30 compte encore pour la veille", () => {
  assert.equal(R.cleJour(new Date(2026, 11, 4, 1, 30), "03:00"), "2026-12-03");
  assert.equal(R.cleJour(new Date(2026, 11, 4, 3, 0), "03:00"), "2026-12-04");
});

test("changement d'heure : pas de jour sauté ni doublé", () => {
  assert.equal(R.decalerCle("2026-03-29", -1), "2026-03-28");
  assert.equal(R.decalerCle("2026-03-28", 1), "2026-03-29");
  assert.equal(R.decalerCle("2026-10-25", 1), "2026-10-26");
  assert.equal(R.decalerCle("2026-12-31", 1), "2027-01-01");
  assert.equal(R.jourSemaine("2026-12-03"), 4);
  assert.equal(R.jourSemaine("2026-12-06"), 7);
});

test("tâches du jour : fixes + hebdo du bon jour", () => {
  const t = R.tachesDuJour(config, planning, "2026-12-02", null);
  assert.deepEqual(t.map((x) => x.cle), ["ouv.a", "hebdo.h1"]);
  assert.equal(t[1].section, "calme");
});

test("report : tâche hebdo non faite passe au lendemain", () => {
  const veille = { coches: {}, ignorees: {}, reportees: [] };
  const rep = R.calculerReports(config, planning, "2026-12-03", veille);
  assert.deepEqual(rep.map((x) => x.cle), ["rep.hebdo.h1"]);
  assert.equal(rep[0].de, "2026-12-02");
});

test("report : rien si faite, ignorée, ou tâche fixe déjà présente", () => {
  assert.equal(R.calculerReports(config, planning, "2026-12-03", { coches: { "hebdo.h1": { par: "S" } } }).length, 0);
  assert.equal(R.calculerReports(config, planning, "2026-12-03", { ignorees: { "hebdo.h1": true } }).length, 0);
  // la tâche fixe "ouv.a" non faite n'est jamais dupliquée
  assert.ok(!R.calculerReports(config, planning, "2026-12-03", {}).some((x) => x.cle.includes("ouv.a")));
});

test("report : une seule fois, pas indéfiniment", () => {
  const jeudi = R.nouvelEtat(config, planning, "2026-12-03", { coches: {} });
  assert.equal(jeudi.reportees.length, 1);
  // jeudi rien n'est fait -> vendredi : la reportée de mercredi ne revient pas, seule h2 (jeudi) est reportée
  const vendredi = R.nouvelEtat(config, planning, "2026-12-04", jeudi);
  assert.deepEqual(vendredi.reportees.map((x) => x.cle), ["rep.hebdo.h2"]);
});

test("pas de veille connue (tablette éteinte) : aucun report", () => {
  assert.deepEqual(R.nouvelEtat(config, planning, "2026-12-03", null).reportees, []);
});

test("coche / décoche / deux taps rapprochés", () => {
  let e = { coches: {} };
  e = R.basculerCoche(e, "ouv.a", "Sarah", "13:10");
  assert.deepEqual(e.coches["ouv.a"], { par: "Sarah", heure: "13:10" });
  e = R.basculerCoche(e, "ouv.a", "Sarah", "13:10");
  assert.equal(e.coches["ouv.a"], undefined);
});

test("ignorer retire la tâche du total", () => {
  const taches = R.tachesDuJour(config, planning, "2026-12-03", { reportees: [{ cle: "rep.x", nom: "X" }] });
  let e = { coches: {}, ignorees: {} };
  assert.deepEqual(R.progression(taches, e), { faites: 0, total: 3, fini: false });
  e = R.ignorer(e, "rep.x");
  e = R.basculerCoche(e, "ouv.a", "S", "1");
  e = R.basculerCoche(e, "hebdo.h2", "S", "1");
  assert.deepEqual(R.progression(taches, e), { faites: 2, total: 2, fini: true });
});

test("mémo visible seulement le jour choisi", () => {
  const m = [{ date: "2026-12-03", texte: "a" }, { date: "2026-12-04", texte: "b" }];
  assert.deepEqual(R.memosDuJour(m, "2026-12-03").map((x) => x.texte), ["a"]);
});

test("rappel : ouverture hors progression, jamais reportée, OK à 11h", () => {
  const cfg = { sections: [{ id: "ouv", nom: "Ouverture", rappel: true, jusqua: "11:00", taches: [{ id: "a", nom: "A" }] },
    { id: "prep", nom: "Prép", taches: [{ id: "b", nom: "B" }] }] };
  const taches = R.tachesDuJour(cfg, null, "2026-12-04", {});
  assert.deepEqual(R.progression(taches, {}), { faites: 0, total: 1, fini: false });
  assert.equal(R.calculerReports({ sections: [{ id: "ouv", rappel: true, taches: [{ id: "z", nom: "Z" }] }] }, null, "2026-12-04", {}).length, 0);
  assert.equal(R.rappelTermine(cfg.sections[0], new Date(2026, 11, 4, 10, 59), "2026-12-04"), false);
  assert.equal(R.rappelTermine(cfg.sections[0], new Date(2026, 11, 4, 11, 0), "2026-12-04"), true);
  assert.equal(R.rappelTermine(cfg.sections[1], new Date(2026, 11, 4, 12, 0), "2026-12-04"), false);
});

test("mémo d'équipe : ce soir = aujourd'hui, demain = lendemain, vide refusé", () => {
  assert.deepEqual(R.nouveauMemo(" Plus de sauce algérienne ", "Karim", "soir", "2026-12-04", 5),
    { date: "2026-12-04", texte: "Plus de sauce algérienne", auteur: "Karim", cree: 5 });
  assert.equal(R.nouveauMemo("x", "", "demain", "2026-12-31", 1).date, "2027-01-01");
  assert.equal(R.nouveauMemo("x", "", "demain", "2026-12-31", 1).auteur, "Équipe");
  assert.equal(R.nouveauMemo("   ", "K", "soir", "2026-12-04", 1), null);
  const l = [{ date: "2026-12-04", texte: "b", cree: 2 }, { date: "2026-12-04", texte: "a", cree: 1 }, { date: "2026-12-04", texte: "c", cree: 3, supprime: true }];
  assert.deepEqual(R.memosDuJour(l, "2026-12-04").map((m) => m.texte), ["a", "b"]);
});

test("colonne : à faire en haut, reportées d'abord, faites en bas dans l'ordre", () => {
  const l = [{ cle: "a" }, { cle: "b" }, { cle: "c", reportee: true }, { cle: "d" }];
  const e = { coches: { a: { heure: "14:10" }, d: { heure: "13:05" } } };
  assert.deepEqual(R.trierColonne(l, e).map((t) => t.cle), ["c", "b", "d", "a"]);
});

test("heure limite : rien, bientôt (30 min avant), en retard, jamais si faite", () => {
  const t = { avant: "15:00" };
  const j = "2026-12-04";
  assert.equal(R.etatHoraire(t, new Date(2026, 11, 4, 14, 29), j, false), "");
  assert.equal(R.etatHoraire(t, new Date(2026, 11, 4, 14, 30), j, false), "bientot");
  assert.equal(R.etatHoraire(t, new Date(2026, 11, 4, 15, 0), j, false), "retard");
  assert.equal(R.etatHoraire(t, new Date(2026, 11, 4, 16, 0), j, true), "");
  assert.equal(R.etatHoraire({}, new Date(2026, 11, 4, 23, 0), j, false), "");
  assert.equal(R.etatHoraire(t, new Date(2026, 11, 5, 1, 0), j, false), "retard");
});

test("températures : lecture, hors norme, comptées dans la progression", () => {
  assert.equal(R.lireTemperature("3,5"), 3.5);
  assert.equal(R.lireTemperature("-18"), -18);
  assert.equal(R.lireTemperature("abc"), null);
  assert.equal(R.lireTemperature("120"), null);
  assert.equal(R.lireTemperature(""), null);
  const cfg = { sections: [{ id: "temp", type: "releves", moments: ["Matin", "Soir"] }, { id: "p", taches: [{ id: "x", nom: "X" }] }],
    releves: [{ id: "f1", nom: "Frigo", min: 0, max: 4 }] };
  const rel = R.relevesDuJour(cfg);
  assert.deepEqual(rel.map((r) => r.cle), ["f1.Matin", "f1.Soir"]);
  assert.equal(R.horsNorme(5, rel[0]), true);
  assert.equal(R.horsNorme(3.5, rel[0]), false);
  let e = R.saisirReleve({ coches: {} }, "f1.Matin", 6, "Sarah", "10:02");
  const taches = R.tachesDuJour(cfg, null, "2026-12-04", e);
  assert.deepEqual(R.progression(taches, e, rel), { faites: 1, total: 3, fini: false });
  const b = R.bilan(cfg, null, "2026-12-04", e);
  assert.equal(b.temperatures.horsNorme.length, 1);
  assert.equal(b.temperatures.manquants[0].cle, "f1.Soir");
  assert.deepEqual(b.parPersonne, { Sarah: 1 });
  assert.equal(b.nonFaites[0].nom, "X");
});

test("il manque : produit vide refusé, sinon noté non acheté", () => {
  assert.equal(R.nouveauManque("  ", "K", "2026-12-04", 1), null);
  assert.deepEqual(R.nouveauManque(" Sauce samouraï ", "Inès", "2026-12-04", 9),
    { produit: "Sauce samouraï", par: "Inès", date: "2026-12-04", cree: 9, achete: false });
});

test("étiquettes : date limite, bientôt, périmé, terminé", () => {
  const ouverture = new Date(2026, 11, 4, 10, 0);
  const e = R.nouvelleEtiquette({ id: "sb", nom: "Sauce blanche", cat: "Cuisine", duree: 72 }, "Sarah", ouverture);
  assert.equal(new Date(e.limite).getDate(), 7);
  assert.equal(R.etatEtiquette(e, new Date(2026, 11, 5, 10, 0)), "ok");
  assert.equal(R.etatEtiquette(e, new Date(2026, 11, 6, 17, 0)), "bientot"); // dernier quart
  assert.equal(R.etatEtiquette(e, new Date(2026, 11, 7, 10, 0)), "perime");
  const f = R.terminerEtiquette(e, "jete", "Karim", new Date(2026, 11, 7, 11, 0));
  assert.equal(R.etatEtiquette(f, new Date(2026, 11, 8)), "fini");
  const e2 = R.nouvelleEtiquette({ id: "s", nom: "Salade", duree: 24 }, "S", new Date(2026, 11, 4, 9, 0));
  assert.deepEqual(R.etiquettesEnCours([e, f, e2]).map((x) => x.nom), ["Salade", "Sauce blanche"]);
});

test("action corrective : notée sur un relevé hors norme, signalée si manquante", () => {
  const cfg = { sections: [{ id: "t", type: "releves", moments: ["Matin"] }], releves: [{ id: "f", nom: "Frigo", min: 0, max: 4 }] };
  let e = R.saisirReleve({}, "f.Matin", 7, "Sarah", "10:00");
  assert.equal(R.bilan(cfg, null, "2026-12-04", e).actionsManquantes.length, 1);
  e = R.ajouterAction(e, "f.Matin", "Produits jetés");
  assert.equal(e.releves["f.Matin"].action, "Produits jetés");
  assert.equal(R.bilan(cfg, null, "2026-12-04", e).actionsManquantes.length, 0);
});
