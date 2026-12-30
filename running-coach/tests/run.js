// node --test tests/run.js
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("fs"), path = require("path");
const { createEnv } = require("./scriptable-mock.js");
const core = require("../RunningCoach-Core.js");

const NOW = new Date(2026, 11, 30, 10); // mercredi
const P = core.normalizeProfile(null);
const mk = (date, type, km, sec, x = {}) => core.validateRun({ date, type, distanceKm: km, durationSec: sec, ...x }, NOW).run;
const allText = (w) => { const out = []; const go = (n) => { if (n._type === "text") out.push(n.text); (n._kids || []).forEach(go); }; go(w); return out.join(" | "); };
const urls = (w) => { const out = []; const go = (n) => { if (n._type !== "spacer" && n._type !== "text" && n._type !== "image" && n.url) out.push(n.url); (n._kids || []).forEach(go); }; go(w); return out; };
const seed = (runs, profile = P) => ({ "/docs/RunningCoach": null, "/docs/RunningCoach/profile.json": JSON.stringify(profile), "/docs/RunningCoach/workouts.json": JSON.stringify({ runs }) });
const saved = (disk) => JSON.parse(disk["/docs/RunningCoach/workouts.json"]).runs;

test("saisies : nombres et durées", () => {
  for (const [s, v] of [["5,02", 5.02], ["5.02 km", 5.02], ["1 234,5", 1234.5], ["1,234.5", 1234.5], ["abc", null], ["", null], ["--", null]]) assert.equal(core.parseNumber(s), v, s);
  for (const [s, v] of [["25", 1500], ["25:10", 1510], ["25,10", 1510], ["25.10", 1510], ["1:02:03", 3723], ["25:70", null], ["", null], ["0", null], ["x", null]]) assert.equal(core.parseDuration(s), v, s);
  assert.equal(core.fmtPace(299.6), "5:00");
  assert.equal(core.fmtDuration(3723), "1:02:03");
});

test("profil initial conforme au brief", () => {
  const g = core.goalPace(P);
  assert.equal(core.fmtRange(g.lo, g.hi), "4:48–5:00");
  assert.deepEqual(P.plan.map((s) => [s.weekday, s.type, s.moment]), [[2, "intervals", ""], [6, "endurance", "soir"]]);
  assert.equal(P.vo2max, 55);
  assert.equal(P.recentSec, null, "aucun temps récent inventé");
  assert.deepEqual(core.normalizeProfile({ goalKm: "x", plan: [{}], vo2max: 999 }), P);
});

test("allure moyenne pondérée par la distance", () => {
  const t = core.totals([mk("2026-12-20", "endurance", 10, 3600), mk("2026-12-22", "other", 5, 1500)]);
  assert.equal(t.km, 15);
  assert.equal(t.pace, 340);
});

test("validation", () => {
  const e = (x) => core.validateRun({ date: "2026-12-20", distanceKm: 5, durationSec: 1500, ...x }, NOW).error;
  assert.equal(e({}), undefined);
  assert.ok(e({ date: "2026-02-30" }) && e({ date: "2026-12-31" }) && e({ distanceKm: null }) && e({ distanceKm: 5000 }) && e({ durationSec: 60 }));
});

test("prochaine séance", () => {
  const n = (runs, d) => core.nextSession(P, runs, d);
  assert.equal(core.isoDate(n([], NOW).date), "2027-01-02");
  assert.equal(n([], new Date(2026, 11, 29, 23, 30)).days, 0);
  const tue = mk("2026-12-29", "intervals", 6, 2100);
  assert.equal(n([tue], new Date(2026, 11, 29, 20)).type, "endurance", "le mardi couru, on passe au samedi");
  const mon = mk("2026-12-28", "intervals", 6, 2100);
  assert.equal(n([mon], new Date(2026, 11, 28, 20)).type, "endurance", "fractionné avancé au lundi");
  assert.equal(n([], new Date(2027, 2, 27, 23)).days, 0, "veille du changement d'heure");
});

test("progression et allègement", () => {
  const iv = (n, rep) => Array.from({ length: n }, (_, i) => mk(core.isoDate(core.addDays(NOW, -1 - 7 * i)), "intervals", 7, 2450, { repPaceSec: rep }));
  const build = (runs) => core.buildWorkout({ type: "intervals" }, P, runs, NOW);
  assert.equal(build([]).title, "6 × 400 m");
  assert.equal(build(iv(3, 295)).title, "4 × 1000 m");
  assert.equal(build(iv(3, 320)).title, "6 × 400 m", "répétitions trop lentes : on ne monte pas");
  for (let i = 0; i < 40; i++) assert.ok(build(iv(i, 295)).km > 0);
  const old = [mk("2026-12-10", "endurance", 8, 3000)];
  assert.equal(core.loadState(old, NOW).reason, "gap");
  assert.equal(core.buildWorkout({ type: "endurance" }, P, old, NOW).km, 6.5);
  const tired = [mk("2026-12-29", "intervals", 7, 2450, { rpe: 9 })];
  assert.equal(core.loadState(tired, NOW).reason, "fatigue");
  const spike = [["2026-12-29", 14], ["2026-12-26", 12], ["2026-12-19", 8], ["2026-12-12", 8], ["2026-12-05", 8]].map(([d, k]) => mk(d, "endurance", k, k * 380));
  assert.equal(core.loadState(spike, NOW).reason, "spike");
});

test("endurance : plafond et hausse d'1 km au plus", () => {
  const b = (km) => core.buildWorkout({ type: "endurance" }, P, [mk("2026-12-26", "endurance", km, km * 380), mk("2026-12-19", "endurance", km, km * 380)], NOW).km;
  assert.equal(b(8), 9);
  assert.equal(b(12), 12);
});

test("forme actuelle : Riegel et temps déclaré", () => {
  assert.equal(core.currentForm(P, [], NOW), null);
  assert.equal(core.currentForm({ ...P, recentSec: 1550 }, [], NOW).source, "declared");
  const f = core.currentForm(P, [mk("2026-12-20", "race", 10, 3180)], NOW);
  assert.ok(f.estimated && Math.abs(f.sec - 1525.3) < 1, String(f.sec));
});

test("conseils", () => {
  const titles = (runs, p = P) => core.recommendations(p, runs, NOW).map((a) => a.title);
  assert.deepEqual(titles([]), ["Bienvenue"]);
  assert.equal(titles([mk("2026-12-26", "endurance", 8, 8 * 330)])[0], "Ralentis l'endurance");
  assert.ok(titles([mk("2026-12-26", "race", 5, 1480)]).includes("Objectif à portée"));
  assert.ok(titles([mk("2026-12-26", "endurance", 8, 8 * 380)]).includes("Référence manquante"));
});

test("conseils : assez courts pour une ligne du grand widget", () => {
  const cases = [[], [mk("2026-12-10", "endurance", 8, 8 * 330)], [mk("2026-12-29", "intervals", 7, 2450, { rpe: 9, repPaceSec: 320 })],
    [mk("2026-12-29", "intervals", 7, 2450, { repPaceSec: 250 })], [mk("2026-12-26", "race", 5, 1480)], [mk("2026-12-26", "race", 10, 3400)], [mk("2026-10-26", "race", 5, 1700)]];
  for (const runs of cases) for (const a of core.recommendations(P, runs, NOW)) assert.ok(`${a.title} : ${a.text}`.length <= 58, a.title + " : " + a.text);
});

test("les exemples ne se mélangent jamais aux vraies séances", () => {
  const real = mk("2026-12-29", "intervals", 6, 2100);
  const m = core.buildModel(P, [...core.sampleRuns(NOW), real], NOW);
  assert.equal(m.demo, false);
  assert.equal(m.all.count, 1);
  assert.equal(core.buildModel(P, core.sampleRuns(NOW), NOW).demo, true);
});

const CSV_EN = `Activity Type,Date,Favorite,Title,Distance,Calories,Time,Avg HR,Max HR,Total Ascent
Running,2026-12-29 18:31:02,false,"Paris, intervals","6.41","480","00:37:25","158","181","52"
Cycling,2026-12-28 10:00:00,false,Ride,"30.10","700","01:10:00","130","150","210"
Trail Running,2026-12-26 19:02:11,false,Trail,"12.50","900","01:20:10.5","150","170","1,024"
Running,29/12/2026,false,x,"5.00","1","00:25:00","--","--","--"`;
const CSV_FR = "\ufeffType d'activité;Date;Favori;Titre;Distance;Calories;Durée;Fréquence cardiaque moyenne;Ascension totale\r\nCourse à pied;2026-12-26 19:02:11;false;Footing;8,02;480;00:51:10;--;96\r\n";

test("import CSV Garmin EN et FR", () => {
  const a = core.runsFromGarminCsv(CSV_EN, P, { now: NOW });
  assert.deepEqual([a.runs.length, a.ignored, a.rejected], [2, 1, 1]);
  assert.deepEqual([a.runs[0].distanceKm, a.runs[0].durationSec, a.runs[0].avgHr, a.runs[0].type, a.runs[0].time], [6.41, 2245, 158, "intervals", "18:31"]);
  assert.deepEqual([a.runs[1].elevM, a.runs[1].durationSec], [1024, 4810]);
  const f = core.runsFromGarminCsv(CSV_FR, P, { now: NOW });
  assert.deepEqual([f.runs[0].distanceKm, f.runs[0].durationSec, f.runs[0].avgHr, f.runs[0].type], [8.02, 3070, null, "endurance"]);
  assert.equal(core.runsFromGarminCsv(CSV_EN, P, { miles: true, now: NOW }).runs[0].distanceKm, 10.316);
  assert.throws(() => core.runsFromGarminCsv("a,b\n1,2", P), /Colonnes introuvables/);
  const again = core.mergeRuns(a.runs, core.runsFromGarminCsv(CSV_EN, P, { now: NOW }).runs);
  assert.deepEqual([again.added, again.skipped], [0, 2], "réimport sans doublon");
});

test("fusion : Garmin remplace les mesures manuelles, garde le ressenti", () => {
  const man = mk("2026-12-29", "intervals", 6.4, 2240, { rpe: 7, repPaceSec: 295, note: "ok" });
  const g = core.runsFromGarminCsv(CSV_EN, P, { now: NOW }).runs;
  const m = core.mergeRuns([man], g);
  const r = m.runs.find((x) => x.date === "2026-12-29");
  assert.deepEqual([m.added, m.updated, r.source, r.distanceKm, r.rpe, r.repPaceSec, r.note], [1, 1, "garmin-csv", 6.41, 7, 295, "ok"]);
});

test("stockage : corruption, sauvegarde, récupération", () => {
  const env = createEnv({ now: NOW }), db = env.core().store();
  assert.equal(db.load().initialized, false);
  db.saveProfile(P);
  db.saveRuns([mk("2026-12-20", "other", 5, 1500)]);
  db.saveRuns([mk("2026-12-20", "other", 5, 1500), mk("2026-12-22", "other", 6, 1900)]);
  const f = "/docs/RunningCoach/workouts.json";
  env.disk[f] = "{cassé";
  assert.equal(db.load().runs.length, 1);
  assert.match(db.load().warnings[0], /restaurées/);
  db.saveRuns(db.load().runs);
  assert.equal(env.disk[f + ".corrupt"], "{cassé");
  assert.equal(JSON.parse(env.disk[f + ".bak"]).runs.length, 1, "la sauvegarde saine est préservée");
});

test("sauvegarde JSON et fichier d'exemple", () => {
  const b = core.parseBackup(core.exportBackup(P, core.sampleRuns(NOW)), NOW);
  assert.equal(b.runs.length, 10);
  assert.throws(() => core.parseBackup("{}"), /sauvegarde RunningCoach/);
  const s = core.parseBackup(fs.readFileSync(path.join(__dirname, "../sample-workouts.json"), "utf8"), new Date(2027, 0, 1));
  assert.ok(s.runs.length === 10 && s.rejected === 0 && s.runs.every((r) => r.source === "sample"));
});

test("rafraîchissement : 3 h ou minuit", () => {
  assert.equal(core.nextRefresh(new Date(2026, 0, 5, 10)).getHours(), 13);
  const n = core.nextRefresh(new Date(2026, 0, 5, 23));
  assert.deepEqual([n.getDate(), n.getHours(), n.getMinutes()], [6, 0, 1]);
});

for (const family of ["small", "medium", "large"]) {
  test(`widget ${family} : données, vide, corrompu`, async () => {
    for (const disk of [seed([mk("2026-12-29", "intervals", 6.4, 2240)]), {}, { ...seed([]), "/docs/RunningCoach/workouts.json": "xx" }, { ...seed([]), "/docs/RunningCoach/profile.json": "[" }]) {
      const env = createEnv({ inWidget: true, family, disk, now: NOW });
      await env.run();
      assert.deepEqual(env.log.errors, []);
      assert.ok(env.log.widget && env.log.completed);
      assert.ok(env.log.widget.refreshAfterDate > NOW);
      const t = allText(env.log.widget);
      assert.match(t, /Endurance/);
      assert.match(t, /\/km/);
      if (saved(seed([])).length === 0 && family !== "small" && !t.includes("6,4")) assert.match(t, /Aucune course/);
      const u = urls(env.log.widget);
      assert.ok(u.length && u.every((x) => /^scriptable:\/\/\/run\/RunningCoach(-\w+)?(\?|$)/.test(x)), u.join());
      if (family === "small") assert.equal(u.length, 1, "une seule zone tactile en petit format");
    }
  });
}

test("widget : provenance affichée", async () => {
  const text = async (runs) => { const e = createEnv({ inWidget: true, family: "medium", disk: seed(runs), now: NOW }); await e.run(); return allText(e.log.widget); };
  assert.match(await text([mk("2026-12-29", "intervals", 6.4, 2240)]), /MANUEL/);
  assert.match(await text([mk("2026-12-29", "intervals", 6.4, 2240, { source: "garmin-csv" })]), /GARMIN/);
  assert.match(await text([mk("2026-12-29", "intervals", 6.4, 2240, { source: "garmin-csv", edited: true })]), /GARMIN MODIFIÉ/);
  assert.match(await text(core.sampleRuns(NOW)), /EXEMPLE/);
  assert.match(await text([]), /réf\./);
});

test("widget sans module Core, et format non géré", async () => {
  const a = createEnv({ inWidget: true, family: "small", missingCore: true });
  await a.run();
  assert.match(allText(a.log.widget), /Core manquant/);
  const b = createEnv({ inWidget: true, family: "accessoryCircular", disk: seed([]), now: NOW });
  await b.run();
  assert.match(allText(b.log.widget), /non pris en charge/);
});

test("RunningCoach dans l'app : menu et lien du widget", async () => {
  const a = createEnv({ disk: seed([]), answers: ["Séances"], now: NOW });
  await a.run();
  assert.deepEqual(a.log.opened, ["scriptable:///run/RunningCoach-Entry"]);
  const b = createEnv({ disk: seed([]), query: { view: "large" }, now: NOW });
  await b.run();
  assert.equal(b.log.presented[0].family, "large");
});

const entry = (o) => createEnv({ script: "RunningCoach-Entry", now: NOW, disk: seed([]), ...o });
test("saisie : ajout après correction d'une erreur", async () => {
  const e = entry({ query: { action: "add" }, answers: ["Fractionné", "Hier",
    { fields: ["6,4", "abc", "158"], tap: "Continuer" },
    { fields: ["6,4", "37,20", "9999"], tap: "Continuer" },
    { fields: ["6,4", "37,20", "158", "52", "7", "", "4:55", "bien"], tap: "Continuer" }, "Enregistrer"] });
  await e.run();
  assert.deepEqual(e.log.errors, []);
  const [r] = saved(e.disk);
  assert.deepEqual([r.date, r.distanceKm, r.durationSec, r.avgHr, r.rpe, r.vo2, r.repPaceSec, r.note, r.source], ["2026-12-29", 6.4, 2240, 158, 7, null, 295, "bien", "manual"]);
  assert.ok(e.log.alerts.some((a) => /Durée invalide/.test(a.message)) && e.log.alerts.some((a) => /FC moyenne/.test(a.message) && /corriger/.test(a.message)));
});

test("saisie : annulation à chaque étape sans écriture", async () => {
  for (const answers of [[-1], ["Endurance", -1], ["Endurance", "Autre date", -1], ["Endurance", "Hier", -1], ["Endurance", "Hier", { fields: ["8", "50"], tap: "Continuer" }, -1]]) {
    const e = entry({ query: { action: "add" }, answers });
    await e.run();
    assert.equal(saved(e.disk).length, 0);
    assert.deepEqual(e.log.errors, []);
  }
});

test("historique : modifier une séance Garmin la marque comme modifiée, puis suppression", async () => {
  const g = mk("2026-12-29", "intervals", 6.4, 2240, { source: "garmin-csv", id: "g1" });
  const e = entry({ disk: seed([g]), query: { action: "history" }, answers: [1, "Modifier", "Fractionné", "Garder", { fields: ["6,5"], tap: "Continuer" }, -1] });
  await e.run();
  assert.deepEqual([saved(e.disk)[0].distanceKm, saved(e.disk)[0].edited, saved(e.disk)[0].id], [6.5, true, "g1"]);
  const n = entry({ disk: seed([g]), query: { action: "history" }, answers: [1, "Modifier", "Endurance", "Garder", { fields: [], tap: "Continuer" }, -1] });
  await n.run();
  assert.deepEqual([saved(n.disk)[0].type, saved(n.disk)[0].edited], ["endurance", false], "changer le type n'altère pas les mesures");
  const d = entry({ disk: seed([g]), query: { action: "history" }, answers: [1, "Supprimer", "Supprimer"] });
  await d.run();
  assert.equal(saved(d.disk).length, 0);
});

test("import CSV depuis le menu", async () => {
  const e = entry({ answers: ["Importer un CSV", "Kilomètres", CSV_EN, "Importer", -1] });
  await e.run();
  assert.equal(saved(e.disk).length, 2);
  const bad = entry({ answers: ["Importer un CSV", "Kilomètres", "nimporte", -1] });
  await bad.run();
  assert.ok(bad.log.alerts.some((a) => a.title === "Erreur" && /Colonnes/.test(a.message)));
});

test("API Garmin : jeton, conversion prudente, erreurs", async () => {
  const act = { activityId: 1, activityName: "Interval", activityType: { typeKey: "running" }, startTimeLocal: "2026-12-29 18:31:02", distance: 6410, duration: 2245.4, averageHR: 158, vO2MaxValue: 52 };
  const go = async (list, status = 200) => {
    const e = entry({ keychain: { "RunningCoach.garminPersonalApiKey": "K" }, answers: ["Importer via API", ...(status === 200 && Array.isArray(list) && list.some((a) => a.distance) ? ["Importer"] : []), -1],
      http: (u) => (u.endsWith("/token") ? { status, body: '{"access_token":"T"}' } : { status: 200, body: JSON.stringify(list) }) });
    await e.run();
    return e;
  };
  const e = await go([act, { ...act, activityId: 2, activityType: { typeKey: "cycling" } }]);
  assert.deepEqual(e.log.requests.map((r) => [r.method, r.headers.Authorization]), [["POST", "ApiKey K"], ["GET", "Bearer T"]]);
  assert.deepEqual([saved(e.disk).length, saved(e.disk)[0].distanceKm, saved(e.disk)[0].vo2, saved(e.disk)[0].source], [1, 6.41, 52, "garmin-api"]);
  assert.ok(!Object.values(e.disk).join().includes('"K"'));
  assert.equal(saved((await go([{ activityId: 3, activityType: { typeKey: "running" }, startTimeLocal: "2026-12-29 18:31:02", distanceInMeters: 5000 }])).disk).length, 0, "champs inconnus : rien d'importé");
  assert.ok((await go([], 401)).log.alerts.some((a) => /Accès refusé/.test(a.message)));
  assert.ok((await go({ x: 1 })).log.alerts.some((a) => /inattendu/.test(a.message)));
});

const settings = (o) => createEnv({ script: "RunningCoach-Settings", now: NOW, ...o });
test("réglages : première initialisation", async () => {
  const e = settings({ answers: ["Charger", { fields: ["25:40", "55", ""], tap: "Enregistrer" }, -1] });
  await e.run();
  assert.deepEqual(e.log.errors, []);
  const p = JSON.parse(e.disk["/docs/RunningCoach/profile.json"]);
  assert.deepEqual([p.recentSec, p.recentDate, saved(e.disk).length], [1540, "2026-12-30", 10]);
});

test("réglages : toutes les valeurs sont modifiables", async () => {
  const e = settings({ disk: seed([]), answers: [
    "Objectif", "Allure cible", { fields: ["4:40", "4:50"], tap: "Enregistrer" },
    "Forme", { fields: ["", "53", "188"], tap: "Enregistrer" },
    "Volume", { fields: ["20", "8", "14"], tap: "Enregistrer" },
    "Montre", { fields: ["Autre", "Plat"], tap: "Enregistrer" },
    "Planning", "+ Ajouter", "jeudi", "Autre course", "Midi", "mardi", "Supprimer", -1,
    "Exporter", "Clé API", { fields: ["SECRET"], tap: "Enregistrer" }, -1] });
  await e.run();
  assert.deepEqual(e.log.errors, []);
  const p = JSON.parse(e.disk["/docs/RunningCoach/profile.json"]);
  assert.deepEqual([p.goalMinSec, p.goalMaxSec, p.vo2max, p.hrMax, p.weeklyKm, p.enduranceMaxKm, p.terrain], [1400, 1450, 53, 188, 20, 14, "Plat"]);
  assert.deepEqual(p.plan.map((s) => [s.weekday, s.moment]), [[4, "midi"], [6, "soir"]]);
  assert.ok(!e.log.exported[0].s.includes("SECRET") && Object.values(e.keychain).includes("SECRET"));
});

test("réglages : exemples, restauration, réinitialisation", async () => {
  const backup = core.exportBackup({ ...P, vo2max: 50 }, [mk("2026-12-20", "other", 5, 1500)]);
  const e = settings({ disk: seed([]), answers: ["Séances d'exemple", "Charger", "Séances d'exemple", "Supprimer", "Restaurer", backup, "Remplacer", "Remplacer", "Réinitialiser", "Réinitialiser", -1] });
  await e.run();
  assert.deepEqual(e.log.errors, []);
  assert.equal(saved(e.disk).length, 1);
  assert.equal(JSON.parse(e.disk["/docs/RunningCoach/profile.json"]).vo2max, 55);
});
