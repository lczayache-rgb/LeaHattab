// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: gray; icon-glyph: sliders-h;

// RunningCoach-Settings — initialisation, profil, planning, sauvegarde.
// À lancer une première fois avant d'ajouter le widget.

async function info(title, message) {
  const a = new Alert();
  a.title = title;
  a.message = message || "";
  a.addAction("OK");
  await a.presentAlert();
}
async function confirm(title, message, action, destructive) {
  const a = new Alert();
  a.title = title;
  a.message = message || "";
  if (destructive) a.addDestructiveAction(action); else a.addAction(action);
  a.addCancelAction("Annuler");
  return (await a.presentAlert()) === 0;
}
async function choose(title, options, message) {
  const a = new Alert();
  a.title = title;
  if (message) a.message = message;
  options.forEach((o) => a.addAction(o));
  a.addCancelAction("Retour");
  return a.presentSheet();
}

// fields : { key, label, value, parse, lo, hi, optional }. Renvoie les valeurs, ou null si annulé.
async function form(core, title, fields, message) {
  const values = fields.map((f) => f.value);
  let error = "";
  for (;;) {
    const a = new Alert();
    a.title = title;
    a.message = (error ? `⚠️ ${error}\n\n` : "") + fields.map((f, i) => `${i + 1}. ${f.label}`).join("\n") + (message ? `\n\n${message}` : "");
    fields.forEach((f, i) => {
      const t = a.addTextField(f.label, values[i]);
      if (f.parse !== "text") keyboard(t, "setNumbersAndPunctuationKeyboard");
    });
    a.addAction("Enregistrer");
    a.addCancelAction("Annuler");
    if ((await a.presentAlert()) !== 0) return null;
    const out = {}, bad = [];
    fields.forEach((f, i) => {
      const s = (values[i] = a.textFieldValue(i).trim());
      if (f.parse === "text") { out[f.key] = s; return; }
      if (!s && f.optional) { out[f.key] = null; return; }
      const n = (f.parse || core.parseNumber)(s);
      if (core.inRange(n, f.lo, f.hi)) out[f.key] = n; else bad.push(f.label);
    });
    if (!bad.length) return out;
    error = `Valeur à corriger : ${bad.join(", ")}.`;
  }
}
// Le type de clavier est un confort : son absence ne doit jamais bloquer la saisie.
function keyboard(field, method) {
  if (typeof field[method] === "function") field[method]();
}
const show = (v) => (v == null ? "" : String(v).replace(".", ","));

async function editGoal(core, db) {
  const p = db.load().profile;
  const i = await choose("Objectif", ["Distance et temps visés", "Allure cible (/km)"]);
  if (i < 0) return;
  if (i === 0) {
    const v = await form(core, "Objectif", [
      { key: "goalKm", label: "Distance (km)", value: show(p.goalKm), lo: 1, hi: 50 },
      { key: "goalMinSec", label: "Temps rapide (ex. 24:00)", value: core.fmtDuration(p.goalMinSec), parse: core.parseDuration, lo: 120, hi: 36000 },
      { key: "goalMaxSec", label: "Temps lent (ex. 25:00)", value: core.fmtDuration(p.goalMaxSec), parse: core.parseDuration, lo: 120, hi: 36000 },
    ], "L'allure cible est recalculée automatiquement.");
    if (!v) return;
    // Un temps de référence n'a de sens que pour la distance à laquelle il a été couru.
    if (v.goalKm !== p.goalKm) Object.assign(v, { recentSec: null, recentDate: null });
    db.saveProfile({ ...p, ...v });
  } else {
    const g = core.goalPace(p);
    const v = await form(core, "Allure cible", [
      { key: "lo", label: "Allure rapide (ex. 4:48)", value: core.fmtPace(g.lo), parse: core.parseDuration, lo: 120, hi: 900 },
      { key: "hi", label: "Allure lente (ex. 5:00)", value: core.fmtPace(g.hi), parse: core.parseDuration, lo: 120, hi: 900 },
    ], "Les temps visés sont recalculés automatiquement.");
    if (v) db.saveProfile({ ...p, goalMinSec: v.lo * p.goalKm, goalMaxSec: v.hi * p.goalKm });
  }
}

async function editForm(core, db) {
  const p = db.load().profile;
  const v = await form(core, "Forme actuelle", [
    { key: "recentSec", label: `Temps récent sur ${core.fmtKm(p.goalKm)} km (facultatif)`, value: p.recentSec ? core.fmtDuration(p.recentSec) : "", parse: core.parseDuration, lo: 120, hi: 36000, optional: true },
    { key: "vo2max", label: "VO2 max de référence", value: show(p.vo2max), lo: 20, hi: 95, optional: true },
    { key: "hrMax", label: "FC max (facultatif)", value: show(p.hrMax), lo: 120, hi: 230, optional: true },
  ], "Une séance de type « Course / test » remplace le temps déclaré.");
  if (!v) return;
  if (v.recentSec !== p.recentSec) v.recentDate = v.recentSec ? core.isoDate(new Date()) : null;
  db.saveProfile({ ...p, ...v });
}

async function editVolume(core, db) {
  const p = db.load().profile;
  const v = await form(core, "Volume", [
    { key: "weeklyKm", label: "Objectif hebdo en km (vide = auto)", value: show(p.weeklyKm), lo: 1, hi: 200, optional: true },
    { key: "enduranceStartKm", label: "Première sortie endurance (km)", value: show(p.enduranceStartKm), lo: 2, hi: 40 },
    { key: "enduranceMaxKm", label: "Sortie endurance maximale (km)", value: show(p.enduranceMaxKm), lo: 2, hi: 60 },
  ]);
  if (v) db.saveProfile({ ...p, ...v });
}

async function editContext(core, db) {
  const p = db.load().profile;
  const v = await form(core, "Montre et terrain", [
    { key: "watch", label: "Montre", value: p.watch, parse: "text" },
    { key: "terrain", label: "Terrain (ex. Vallonné, Plat)", value: p.terrain, parse: "text" },
  ]);
  if (v) db.saveProfile({ ...p, ...v });
}

const sessionLabel = (core, s) => `${core.JOURS[s.weekday]} · ${core.TYPES[s.type]}${s.moment ? " · " + s.moment : ""}`;

async function sessionForm(core) {
  const order = [1, 2, 3, 4, 5, 6, 0];
  const d = await choose("Jour", order.map((x) => core.JOURS[x]));
  if (d < 0) return null;
  const keys = Object.keys(core.TYPES);
  const t = await choose("Type", keys.map((k) => core.TYPES[k]));
  if (t < 0) return null;
  const moments = ["", "matin", "midi", "soir"];
  const m = await choose("Moment", ["Non précisé", "Matin", "Midi", "Soir"]);
  return m < 0 ? null : { weekday: order[d], type: keys[t], moment: moments[m] };
}

async function editPlan(core, db) {
  for (;;) {
    const p = db.load().profile;
    const i = await choose("Planning hebdomadaire", [...p.plan.map((s) => sessionLabel(core, s)), "+ Ajouter une séance"], `${p.plan.length} séance(s) par semaine`);
    if (i < 0) return;
    const plan = [...p.plan];
    if (i === plan.length) {
      const s = await sessionForm(core);
      if (s) plan.push(s);
    } else {
      const a = await choose(sessionLabel(core, plan[i]), ["Modifier", "Supprimer"]);
      if (a === 0) {
        const s = await sessionForm(core);
        if (s) plan[i] = s;
      } else if (a === 1) {
        if (plan.length === 1) { await info("Impossible", "Garde au moins une séance."); continue; }
        plan.splice(i, 1);
      }
    }
    db.saveProfile({ ...p, plan });
  }
}

async function samples(core, db) {
  const { runs } = db.load();
  if (runs.some((r) => r.source === "sample")) {
    if (await confirm("Supprimer les exemples ?", "Tes vraies séances ne sont pas touchées.", "Supprimer")) db.saveRuns(runs.filter((r) => r.source !== "sample"));
    return;
  }
  if (await confirm("Charger des séances fictives ?", "Elles portent le badge EXEMPLE et ne sont plus prises en compte dès ta première vraie séance.", "Charger")) {
    db.saveRuns([...runs, ...core.sampleRuns()]);
  }
}

async function exportData(core, db) {
  const { profile, runs } = db.load();
  try {
    await DocumentPicker.exportString(core.exportBackup(profile, runs), `RunningCoach-${core.isoDate(new Date())}.json`);
  } catch (e) { console.log(`Export annulé ou refusé : ${e}`); }
}

async function importData(core, db) {
  let path;
  try { path = await DocumentPicker.openFile(); } catch (e) { return; }
  const b = core.parseBackup(FileManager.local().readString(path));
  const i = await choose("Restaurer", ["Fusionner les séances", "Remplacer séances et réglages"], `${b.runs.length} séance(s) dans le fichier${b.rejected ? `, ${b.rejected} illisible(s)` : ""}.`);
  if (i === 0) db.saveRuns(core.mergeRuns(db.load().runs, b.runs).runs);
  if (i === 1 && (await confirm("Tout remplacer ?", "Les séances et réglages actuels seront remplacés.", "Remplacer", true))) {
    db.saveRuns(b.runs);
    if (b.profile) db.saveProfile(b.profile);
  }
  if (i >= 0) await info("Restauration terminée", `${db.load().runs.length} séance(s) enregistrée(s).`);
}

async function garminKey(core) {
  const k = core.GARMIN.keychain;
  if (Keychain.contains(k)) {
    if (await confirm("Clé Garmin enregistrée", "Elle est stockée dans le trousseau iOS.", "Supprimer la clé", true)) Keychain.remove(k);
    return;
  }
  const a = new Alert();
  a.title = "Clé API personnelle Garmin";
  a.message = "Expérimental. À créer dans Garmin Connect web, page Personal API Key. Elle donne accès à tes données : ne la partage pas. Elle reste dans le trousseau iOS et n'est envoyée qu'à Garmin.";
  a.addSecureTextField("Clé API", "");
  a.addAction("Enregistrer");
  a.addCancelAction("Annuler");
  if ((await a.presentAlert()) !== 0) return;
  const key = a.textFieldValue(0).trim();
  if (key) Keychain.set(k, key);
}

async function reset(core, db) {
  if (!(await confirm("Réinitialiser les réglages ?", "Le profil revient aux valeurs initiales. Les séances sont conservées.", "Réinitialiser", true))) return;
  db.saveProfile(core.DEFAULT_PROFILE);
}

async function firstRun(core, db) {
  db.saveProfile(core.DEFAULT_PROFILE);
  const a = new Alert();
  a.title = "Bienvenue dans Running Coach";
  a.message = "Objectif 5 km en 24–25 min, fractionné le mardi, endurance le samedi soir. Tout est modifiable.\n\nVeux-tu des séances fictives pour voir le rendu du widget ?";
  a.addAction("Commencer sans exemple");
  a.addAction("Charger les exemples");
  if ((await a.presentAlert()) === 1) db.saveRuns([...db.load().runs, ...core.sampleRuns()]);
  await editForm(core, db);
}

async function main() {
  let core;
  try { core = importModule("RunningCoach-Core"); } catch (e) {
    return info("Module manquant", "Ajoute le script RunningCoach-Core dans Scriptable, puis relance.");
  }
  const db = core.store();
  const items = [
    ["Objectif et allure", editGoal], ["Planning", editPlan], ["Forme : temps récent, VO2 max, FC", editForm],
    ["Volume", editVolume], ["Montre et terrain", editContext], ["Séances d'exemple", samples],
    ["Exporter une sauvegarde", exportData], ["Restaurer une sauvegarde", importData],
    ["Clé API Garmin (expérimental)", garminKey], ["Réinitialiser les réglages", reset],
  ];
  try {
    if (!db.load().initialized) await firstRun(core, db);
  } catch (e) { console.error(e); return info("Initialisation impossible", String((e && e.message) || e)); }
  for (;;) {
    const { profile: p, runs, warnings } = db.load();
    const g = core.goalPace(p);
    const real = runs.filter((r) => r.source !== "sample").length;
    const i = await choose("Réglages Running Coach", items.map((x) => x[0]), [
      `${core.fmtKm(p.goalKm)} km en ${core.fmtDuration(p.goalMinSec)}–${core.fmtDuration(p.goalMaxSec)} (${core.fmtRange(g.lo, g.hi)}/km)`,
      `${real} séance(s) réelle(s), ${runs.length - real} exemple(s)`, `Version ${core.VERSION}`, ...warnings,
    ].join("\n"));
    if (i < 0) return;
    try { await items[i][1](core, db); } catch (e) { console.error(e); await info("Erreur", String((e && e.message) || e)); }
  }
}

await main();
Script.complete();
