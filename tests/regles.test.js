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

test("bascule à 6h : la fermeture et le ménage après minuit comptent pour la veille", () => {
  assert.equal(R.cleJour(new Date(2026, 11, 6, 0, 20), "06:00"), "2026-12-05");
  assert.equal(R.cleJour(new Date(2026, 11, 6, 5, 59), "06:00"), "2026-12-05");
  assert.equal(R.cleJour(new Date(2026, 11, 6, 6, 0), "06:00"), "2026-12-06");
});

test("ménage de nuit : visible de 0h30 à 6h, hors progression, jamais reporté", () => {
  const nuit = { id: "menage", nuit: true, de: "00:30", a: "06:00", taches: [{ id: "m1", nom: "Laver sol" }] };
  assert.equal(R.nuitActive(nuit, new Date(2026, 11, 6, 0, 29)), false); // ici de 00:30
  assert.equal(R.nuitActive(nuit, new Date(2026, 11, 6, 0, 30)), true);
  assert.equal(R.nuitActive(nuit, new Date(2026, 11, 6, 5, 59)), true);
  assert.equal(R.nuitActive(nuit, new Date(2026, 11, 6, 6, 0)), false);
  assert.equal(R.nuitActive({ nuit: true, de: "23:00", a: "02:00" }, new Date(2026, 11, 6, 1, 0)), true);
  const cfg = { sections: [{ id: "p", taches: [{ id: "a", nom: "A" }] }, nuit] };
  const taches = R.tachesDuJour(cfg, null, "2026-12-05", {});
  assert.deepEqual(R.progression(taches, {}), { faites: 0, total: 1, fini: false });
  assert.equal(R.calculerReports(cfg, null, "2026-12-06", {}).length, 0);
  const b = R.bilan(cfg, null, "2026-12-05", { coches: { "menage.m1": { par: "Nadia" } } });
  assert.deepEqual([b.menage.faites, b.menage.total], [1, 1]);
  assert.equal(b.nonFaites.length, 1);
});

test("mise en place : cochée l'après-midi, recomplétée le soir pour demain (bonus)", () => {
  const sec = { id: "mep", nom: "Mise en place", soir: "21:00", taches: [{ id: "dyna", nom: "Sauce dynamite", quantite: "20 biberons", pourDemain: true }, { id: "hotte", nom: "Nettoyer la hotte" }] };
  assert.equal(R.modeSoir(sec, new Date(2026, 11, 5, 20, 59), "2026-12-05"), false);
  assert.equal(R.modeSoir(sec, new Date(2026, 11, 5, 21, 0), "2026-12-05"), true);
  assert.equal(R.modeSoir(sec, new Date(2026, 11, 6, 1, 0), "2026-12-05"), true);
  const taches = R.tachesDuJour({ sections: [sec] }, null, "2026-12-05", {});
  assert.equal(taches[0].quantite, "20 biberons");
  let e = R.basculerCoche({ coches: {} }, "mep.dyna", "Karim", "15:00");
  e = R.basculerCoche(e, R.cleSoir("mep.dyna"), "Inès", "22:10");
  assert.deepEqual(R.progression(taches, e), { faites: 1, total: 2, fini: false });
  assert.deepEqual(R.pourDemain(taches, e), { faites: 1, total: 1 }); // la hotte n'est pas "pour demain"
});

test("FAQ : recherche sans accents, tous les mots", () => {
  const f = [{ q: "Où sont les gobelets ?", r: "Réserve, étagère du haut" }, { q: "Friteuse en panne", r: "Appeler le gérant" }];
  assert.equal(R.chercherFaq(f, "etagere").length, 1);
  assert.equal(R.chercherFaq(f, "FRITEUSE gérant").length, 1);
  assert.equal(R.chercherFaq(f, "").length, 2);
  assert.equal(R.chercherFaq(f, "pizza").length, 0);
});

test("tâche d'un jour précis : seulement ce jour-là (nuit de lundi = lundi avec bascule à 6h)", () => {
  const cfg = { bascule: "06:00", sections: [{ id: "menage", nuit: true, taches: [{ id: "q", nom: "Quotidien" }, { id: "l", nom: "Hotte intérieur", jours: [1] }] }] };
  const lundi = R.cleJour(new Date(2026, 11, 8, 1, 30), "06:00"); // mardi 1h30 -> lundi
  assert.equal(lundi, "2026-12-07");
  assert.deepEqual(R.tachesDuJour(cfg, null, lundi, {}).map((x) => x.nom), ["Quotidien", "Hotte intérieur"]);
  assert.deepEqual(R.tachesDuJour(cfg, null, "2026-12-08", {}).map((x) => x.nom), ["Quotidien"]);
});

test("rappel sans heure limite (ménage de nuit) : jamais validé tout seul, hors progression", () => {
  const sec = { id: "menage", nuit: true, rappel: true, taches: [{ id: "p1", nom: "Ne jamais mélanger les produits" }] };
  assert.equal(R.rappelTermine(sec, new Date(2026, 11, 6, 3, 0), "2026-12-05"), false);
  const taches = R.tachesDuJour({ sections: [sec] }, null, "2026-12-05", {});
  assert.deepEqual(R.progression(taches, {}), { faites: 0, total: 0, fini: false });
});

test("huile : test du soir -> consigne du lendemain matin (changer si > 20 %)", () => {
  const cfg = { huile: { seuil: 20, matin: { section: "mep", avant: "10:30" }, soir: { section: "fer" },
    friteuses: [{ id: "metro", nom: "Friteuse Métro" }, { id: "frites", nom: "Friteuse frites" }, { id: "poulet", nom: "Friteuse poulet" }] },
    sections: [{ id: "mep", taches: [] }, { id: "fer", taches: [] }] };
  let samedi = R.nouvelEtat(cfg, null, "2026-12-05", null);
  const matin = R.tachesDuJour(cfg, null, "2026-12-05", samedi).filter((x) => x.huile === "matin");
  assert.deepEqual(matin.map((x) => x.nom), ["Tester l’huile · Friteuse Métro", "Tester l’huile · Friteuse frites", "Tester l’huile · Friteuse poulet"]);
  samedi = R.noterHuile(samedi, "metro", 23, "Zahid", "23:40");
  samedi = R.noterHuile(samedi, "frites", 20, "Zahid", "23:41");
  assert.ok(samedi.coches["huile.soir.metro"]);
  const dimanche = R.nouvelEtat(cfg, null, "2026-12-06", samedi);
  const m = R.tachesDuJour(cfg, null, "2026-12-06", dimanche).filter((x) => x.huile === "matin");
  assert.equal(m[0].nom, "Changer l’huile · Friteuse Métro"); assert.equal(m[0].changer, true); assert.match(m[0].consigne, /23 %/);
  assert.equal(m[1].nom, "Vérifier l’huile · Friteuse frites"); // 20 % pile : pas besoin de changer
  assert.equal(m[2].nom, "Tester l’huile · Friteuse poulet");
  assert.equal(m[0].avant, "10:30");
  assert.equal(R.calculerReports(cfg, null, "2026-12-07", dimanche).length, 0); // jamais reportées
  assert.equal(R.lirePourcentage("18,5"), 18.5); assert.equal(R.lirePourcentage("abc"), null); assert.equal(R.lirePourcentage("90"), null);
});

test("toilettes à créneaux : un seul passage visible à la fois, chacun compté et jamais reporté", () => {
  const cfg = { sections: [{ id: "mep", taches: [{ id: "wc", nom: "Vérifier les toilettes", creneaux: ["11:00", "15:00", "18:00"] }] }] };
  const l = R.tachesDuJour(cfg, null, "2026-12-11", {});
  assert.deepEqual(l.map((x) => x.cle), ["mep.wc@11:00", "mep.wc@15:00", "mep.wc@18:00"]);
  const vis = (h, m) => l.filter((x) => R.visibleMaintenant(x, new Date(2026, 11, 11, h, m), "2026-12-11")).map((x) => x.avant);
  assert.deepEqual(vis(10, 0), ["11:00"]);
  assert.deepEqual(vis(11, 0), ["15:00"]);
  assert.deepEqual(vis(16, 30), ["18:00"]);
  assert.deepEqual(vis(19, 0), []);
  assert.equal(R.progression(l, {}).total, 3);
  assert.equal(R.calculerReports(cfg, null, "2026-12-12", {}).length, 0);
});

test("mémo du gérant : non lu tant que « J'ai lu » n'est pas touché, jamais pour les mots de l'équipe", () => {
  const m = [{ id: "a", date: "2026-12-11", texte: "Réunion 15h", auteur: "Gérant", cree: 1 },
    { id: "b", date: "2026-12-11", texte: "Plus de sauce", auteur: "Karim", cree: 2 },
    { id: "c", date: "2026-12-12", texte: "Demain", auteur: "Gérant", cree: 3 }];
  assert.deepEqual(R.memosGerantNonLus(m, "2026-12-11", []).map((x) => x.id), ["a"]);
  assert.deepEqual(R.memosGerantNonLus(m, "2026-12-11", ["a"]), []);
  assert.deepEqual(R.memosGerantNonLus(m, "2026-12-12", ["a"]).map((x) => x.id), ["c"]);
});
