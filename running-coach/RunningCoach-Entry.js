// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: green; icon-glyph: pencil-alt;

// RunningCoach-Entry — saisie, modification et import des séances.

const TYPE_KEYS = ["intervals", "endurance", "race", "other"];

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
  a.addCancelAction("Annuler");
  return a.presentSheet(); // -1 si annulé
}

// Le type de clavier est un confort : son absence ne doit jamais bloquer la saisie.
function keyboard(field, method) {
  if (typeof field[method] === "function") field[method]();
}

async function pickDate(core, current) {
  const now = new Date();
  const opts = ["Aujourd'hui", "Hier", "Autre date…"];
  if (current) opts.unshift(`Garder ${core.shortDate(core.parseDate(current))}`);
  let i = await choose("Date de la séance", opts);
  if (i < 0) return null;
  if (current) { if (i === 0) return current; i--; }
  if (i < 2) return core.isoDate(core.addDays(now, -i));
  const p = new DatePicker();
  p.initialDate = current ? core.parseDate(current) : now;
  p.maximumDate = now;
  try { return core.isoDate(await p.pickDate()); } catch (e) { return null; } // annulation
}

// Formulaire commun ajout / modification. Renvoie une séance valide, ou null si annulé.
async function runForm(core, existing) {
  const t = await choose("Type de séance", TYPE_KEYS.map((k) => core.TYPES[k] + (existing && existing.type === k ? " ✓" : "")));
  if (t < 0) return null;
  const type = TYPE_KEYS[t];
  const date = await pickDate(core, existing && existing.date);
  if (!date) return null;

  const e = existing || {};
  const show = (v) => (v == null ? "" : String(v).replace(".", ","));
  const v = {
    dist: show(e.distanceKm), dur: e.durationSec ? core.fmtDuration(e.durationSec) : "", hr: show(e.avgHr),
    elev: show(e.elevM), rep: e.repPaceSec ? core.fmtPace(e.repPaceSec) : "", vo2: show(e.vo2), rpe: show(e.rpe), note: e.note || "",
  };
  let error = "";
  for (;;) {
    const a = new Alert();
    a.title = `${core.TYPES[type]} · ${core.shortDate(core.parseDate(date))}`;
    a.message = (error ? `⚠️ ${error}\n\n` : "") +
      "1. Distance (km)\n2. Durée : 25:10 ou 25,10 = 25 min 10 s\n3. FC moyenne\n4. Dénivelé + (m)\n5. Ressenti de 1 à 10\n6. VO2 max affichée par la montre" +
      (type === "intervals" ? "\n7. Allure des répétitions (/km)" : "") + "\nSeules distance et durée sont obligatoires.";
    keyboard(a.addTextField("Distance, ex. 5,02", v.dist), "setDecimalPadKeyboard");
    keyboard(a.addTextField("Durée, ex. 25:10", v.dur), "setNumbersAndPunctuationKeyboard");
    keyboard(a.addTextField("FC moyenne", v.hr), "setNumberPadKeyboard");
    keyboard(a.addTextField("Dénivelé + (m)", v.elev), "setNumberPadKeyboard");
    keyboard(a.addTextField("Ressenti 1-10", v.rpe), "setNumberPadKeyboard");
    keyboard(a.addTextField("VO2 max", v.vo2), "setDecimalPadKeyboard");
    if (type === "intervals") keyboard(a.addTextField("Allure répétitions, ex. 4:55", v.rep), "setNumbersAndPunctuationKeyboard");
    a.addTextField("Note", v.note);
    a.addAction("Continuer");
    a.addCancelAction("Annuler");
    if ((await a.presentAlert()) !== 0) return null;
    const f = (i) => a.textFieldValue(i).trim();
    const k = type === "intervals" ? 1 : 0;
    Object.assign(v, { dist: f(0), dur: f(1), hr: f(2), elev: f(3), rpe: f(4), vo2: f(5), rep: k ? f(6) : "", note: f(6 + k) });

    // Un champ facultatif rempli mais illisible est signalé, jamais ignoré en silence.
    const bad = [];
    const opt = (s, name, lo, hi, parse = core.parseNumber) => {
      if (!s) return null;
      const n = parse(s);
      if (!core.inRange(n, lo, hi)) bad.push(name);
      return n;
    };
    const raw = {
      ...e, type, date, distanceKm: core.parseNumber(v.dist), durationSec: core.parseDuration(v.dur),
      avgHr: opt(v.hr, "FC moyenne", 40, 230), elevM: opt(v.elev, "dénivelé", 0, 10000), rpe: opt(v.rpe, "ressenti", 1, 10),
      vo2: opt(v.vo2, "VO2 max", 20, 95), repPaceSec: opt(v.rep, "allure des répétitions", 120, 900, core.parseDuration),
      note: v.note, source: e.source || "manual",
    };
    if (bad.length) { error = `Valeur à corriger : ${bad.join(", ")}.`; continue; }
    const measured = ["date", "distanceKm", "durationSec", "avgHr", "elevM", "vo2"];
    if (existing && core.isMeasured(existing) && measured.some((x) => raw[x] !== existing[x])) raw.edited = true;
    const res = core.validateRun(raw);
    if (res.error) { error = res.error; continue; }
    return res.run;
  }
}

const describe = (core, r) =>
  `${core.fmtKm(r.distanceKm, 2)} km en ${core.fmtDuration(r.durationSec)}\nAllure : ${core.fmtPace(core.paceOf(r))}/km\nSource : ${core.SOURCES[r.source].long}`;

async function addRun(core, db) {
  const run = await runForm(core, null);
  if (!run) return;
  if (!(await confirm("Enregistrer ?", describe(core, run), "Enregistrer"))) return;
  const { profile, runs } = db.load();
  const twin = runs.find((r) => r.source !== "sample" && r.date === run.date && Math.abs(r.distanceKm - run.distanceKm) <= 0.03 * run.distanceKm);
  if (twin && !(await confirm("Séance déjà présente ?", `Une séance similaire existe ce jour-là :\n${describe(core, twin)}`, "Ajouter quand même"))) return;
  runs.push(run);
  db.saveRuns(runs);
  const m = core.buildModel(profile, db.load().runs);
  const n = m.next;
  await info("Séance enregistrée ✓",
    `${m.advice.slice(0, 2).map((a) => `${a.title} : ${a.text}`).join("\n\n")}` +
    (n ? `\n\nProchaine séance, ${core.shortDate(n.date)} :\n${n.title}, ${core.fmtKm(n.km)} km, ${core.fmtRange(n.paceLo, n.paceHi)}/km` : ""));
}

async function editRun(core, db, id) {
  const run = db.load().runs.find((r) => r.id === id);
  if (!run) return;
  const i = await choose(`${core.TYPES[run.type]} · ${core.shortDate(core.parseDate(run.date))}`, ["Modifier", "Supprimer"], describe(core, run) + (run.note ? `\n${run.note}` : ""));
  if (i === 0) {
    const next = await runForm(core, run);
    if (next) db.saveRuns(db.load().runs.map((r) => (r.id === id ? next : r)));
  } else if (i === 1 && (await confirm("Supprimer cette séance ?", describe(core, run), "Supprimer", true))) {
    db.saveRuns(db.load().runs.filter((r) => r.id !== id));
  }
}

async function history(core, db) {
  for (;;) {
    const { runs } = db.load();
    if (!runs.length) return info("Historique vide", "Ajoute une séance ou importe un fichier Garmin.");
    const t = core.totals(core.activeRuns(runs).runs);
    let selected = null;
    const table = new UITable();
    table.showSeparators = true;
    const head = new UITableRow();
    head.isHeader = true;
    head.height = 60;
    head.addText(`${core.fmtKm(t.km)} km · ${t.count} séances`, `Allure moyenne ${core.fmtPace(t.pace)}/km · ${core.fmtDuration(t.sec)}`);
    table.addRow(head);
    for (const r of runs) {
      const line = new UITableRow();
      line.height = 62;
      line.dismissOnSelect = true;
      line.onSelect = () => { selected = r.id; };
      const a = line.addText(`${core.shortDate(core.parseDate(r.date))} · ${core.TYPES[r.type]}`, core.SOURCES[r.source].long + (r.edited ? " (modifié)" : ""));
      a.widthWeight = 62;
      const b = line.addText(`${core.fmtKm(r.distanceKm, 2)} km`, `${core.fmtPace(core.paceOf(r))}/km`);
      b.widthWeight = 38;
      b.rightAligned();
      table.addRow(line);
    }
    await table.present();
    if (!selected) return;
    await editRun(core, db, selected);
  }
}

async function applyImport(core, db, res) {
  const extra = [res.ignored ? `${res.ignored} autre(s) sport(s) ignoré(s)` : "", res.rejected ? `${res.rejected} ligne(s) illisible(s)` : ""].filter(Boolean).join(", ");
  if (!res.runs.length) return info("Rien à importer", extra || "Aucune course trouvée.");
  const preview = [...res.runs].sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 4)
    .map((r) => `${core.shortDate(core.parseDate(r.date))} : ${core.fmtKm(r.distanceKm, 2)} km, ${core.fmtPace(core.paceOf(r))}/km`).join("\n");
  if (!(await confirm(`Importer ${res.runs.length} course(s) ?`, `Vérifie que ces valeurs sont justes :\n\n${preview}${extra ? `\n\n${extra}` : ""}`, "Importer"))) return;
  const merged = core.mergeRuns(db.load().runs, res.runs);
  db.saveRuns(merged.runs);
  await info("Import terminé ✓", `${merged.added} ajoutée(s), ${merged.updated} complétée(s), ${merged.skipped} déjà présente(s).\n\nLe type de séance est déduit du titre ou du jour : corrige-le dans l'historique si besoin.`);
}

async function importCsv(core, db) {
  const unit = await choose("Unités de ton compte Garmin", ["Kilomètres", "Miles"], "Choisis ensuite le fichier Activities.csv exporté depuis Garmin Connect web.");
  if (unit < 0) return;
  let path;
  try { path = await DocumentPicker.openFile(); } catch (e) { return; } // annulation
  const text = FileManager.local().readString(path);
  await applyImport(core, db, core.runsFromGarminCsv(text, db.load().profile, { miles: unit === 1 }));
}

async function importApi(core, db) {
  if (!Keychain.contains(core.GARMIN.keychain)) {
    return info("Clé Garmin absente", "Crée une clé Personal API dans Garmin Connect web, puis enregistre-la dans RunningCoach-Settings › Clé API Garmin.");
  }
  await applyImport(core, db, await core.fetchGarminRuns(Keychain.get(core.GARMIN.keychain), db.load().profile));
}

async function main() {
  let core;
  try { core = importModule("RunningCoach-Core"); } catch (e) {
    return info("Module manquant", "Ajoute le script RunningCoach-Core dans Scriptable, puis relance.");
  }
  const db = core.store();
  const actions = [
    ["Ajouter une séance", addRun], ["Historique, modifier, supprimer", history],
    ["Importer un CSV Garmin", importCsv], ["Importer via API Garmin (expérimental)", importApi],
  ];
  const guarded = async (fn) => {
    try { await fn(core, db); } catch (e) { console.error(e); await info("Erreur", String((e && e.message) || e)); }
  };
  const asked = args.queryParameters && args.queryParameters.action;
  if (asked === "add") return guarded(addRun);
  if (asked === "history") return guarded(history);
  for (;;) {
    const { warnings } = db.load();
    const i = await choose("Séances", actions.map((a) => a[0]), warnings.join("\n"));
    if (i < 0) return;
    await guarded(actions[i][1]);
  }
}

await main();
Script.complete();
