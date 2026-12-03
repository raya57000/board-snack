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
