// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: deep-blue; icon-glyph: cogs;

// RunningCoach-Core — module partagé (ne pas lancer directement).
// Contient : dates/formats, stockage JSON, statistiques, logique coach, imports.
// La logique est pure (aucune API Scriptable) sauf les sections STOCKAGE et GARMIN API.

const VERSION = "1.0.0";
const SCRIPTS = { widget: "RunningCoach", entry: "RunningCoach-Entry", settings: "RunningCoach-Settings" };
const DAY = 86400000;

// ───────────────────────── Dates et formats ─────────────────────────

const JOURS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const JOURS_C = ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."];
const MOIS_C = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];

const p2 = (n) => String(n).padStart(2, "0");
const isoDate = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
// Midi local : évite les décalages de jour aux changements d'heure.
function parseDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s));
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3], 12);
  return isoDate(d) === s ? d : null;
}
function addDays(d, n) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 12);
}
const dayDiff = (a, b) => Math.round((addDays(b, 0) - addDays(a, 0)) / DAY);
const mondayOf = (d) => addDays(d, -((d.getDay() + 6) % 7));
const shortDate = (d) => `${JOURS_C[d.getDay()]} ${d.getDate()} ${MOIS_C[d.getMonth()]}`;
function relativeDay(days) {
  if (days <= 0) return "Aujourd'hui";
  return days === 1 ? "Demain" : `Dans ${days} jours`;
}

function fmtPace(sec) {
  if (!Number.isFinite(sec) || sec <= 0) return "–:––";
  const s = Math.round(sec);
  return `${Math.floor(s / 60)}:${p2(s % 60)}`;
}
const fmtRange = (a, b) => `${fmtPace(a)}–${fmtPace(b)}`;
function fmtDuration(sec) {
  if (!Number.isFinite(sec) || sec <= 0) return "–";
  const s = Math.round(sec), h = Math.floor(s / 3600);
  return h ? `${h}:${p2(Math.floor((s % 3600) / 60))}:${p2(s % 60)}` : `${Math.floor(s / 60)}:${p2(s % 60)}`;
}
function fmtKm(km, digits = 1) {
  if (!Number.isFinite(km)) return "–";
  return km.toFixed(digits).replace(/\.0+$/, "").replace(".", ",");
}

// Accepte 5.02, 5,02, « 5,02 km », 1 234,5 et 1,234.5. Renvoie null si illisible.
function parseNumber(v) {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  let s = String(v == null ? "" : v).replace(/[\s\u00a0\u202f]/g, "").replace(/(km|m|bpm)$/i, "");
  if (s.includes(",") && s.includes(".")) {
    s = s.lastIndexOf(",") > s.lastIndexOf(".") ? s.replace(/\./g, "").replace(",", ".") : s.replace(/,/g, "");
  } else s = s.replace(",", ".");
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null;
}

// Durée en secondes. « 25 » = 25 min ; « 25:10 », « 25.10 », « 25,10 » = 25 min 10 s ;
// « 1:02:03 » = 1 h 02 min 03 s. (Le pavé décimal iOS n'a pas de « : ».)
function parseDuration(v) {
  const s = String(v == null ? "" : v).trim();
  if (!/^\d+([:.,' ]\d{1,2}){0,2}$/.test(s)) return null;
  const p = s.split(/[:.,' ]/).map(Number);
  if (p.slice(1).some((x) => x > 59)) return null;
  const sec = p.length === 1 ? p[0] * 60 : p.length === 2 ? p[0] * 60 + p[1] : p[0] * 3600 + p[1] * 60 + p[2];
  return sec > 0 ? sec : null;
}

// ───────────────────────── Modèle de données ─────────────────────────

const TYPES = {
  intervals: "Fractionné",
  endurance: "Endurance",
  race: "Course / test",
  other: "Autre course",
};
const SOURCES = {
  manual: { label: "MANUEL", long: "Saisie manuelle" },
  "garmin-csv": { label: "GARMIN", long: "Import CSV Garmin Connect" },
  "garmin-api": { label: "GARMIN", long: "Import API personnelle Garmin" },
  sample: { label: "EXEMPLE", long: "Donnée fictive d'exemple" },
};
const isMeasured = (run) => String(run.source).startsWith("garmin");
function sourceLabel(run) {
  const base = (SOURCES[run.source] || SOURCES.manual).label;
  return isMeasured(run) && run.edited ? base + " MODIFIÉ" : base;
}

const DEFAULT_PROFILE = {
  schema: 1,
  goalKm: 5,
  goalMinSec: 24 * 60, // l'allure cible (4:48–5:00/km) est déduite de ces temps
  goalMaxSec: 25 * 60,
  plan: [
    { weekday: 2, type: "intervals", moment: "" },
    { weekday: 6, type: "endurance", moment: "soir" },
  ],
  vo2max: 55, // valeur de référence déclarée, pas une mesure
  recentSec: null, // temps récent sur la distance objectif : à renseigner
  recentDate: null,
  hrMax: null,
  weeklyKm: null, // null = calcul automatique d'après le plan
  enduranceStartKm: 7,
  enduranceMaxKm: 12,
  watch: "Garmin Forerunner 165",
  terrain: "Vallonné",
};

const inRange = (v, lo, hi) => typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;

function normalizeProfile(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const d = DEFAULT_PROFILE, out = { ...d };
  const num = (k, lo, hi, nullable) => {
    if (inRange(r[k], lo, hi)) out[k] = r[k];
    else if (nullable && r[k] === null) out[k] = null;
  };
  num("goalKm", 1, 50);
  num("goalMinSec", 120, 36000);
  num("goalMaxSec", 120, 36000);
  if (out.goalMinSec > out.goalMaxSec) [out.goalMinSec, out.goalMaxSec] = [out.goalMaxSec, out.goalMinSec];
  num("vo2max", 20, 95, true);
  num("recentSec", 120, 36000, true);
  num("hrMax", 120, 230, true);
  num("weeklyKm", 1, 200, true);
  num("enduranceStartKm", 2, 40);
  num("enduranceMaxKm", 2, 60);
  out.enduranceMaxKm = Math.max(out.enduranceMaxKm, out.enduranceStartKm);
  if (parseDate(r.recentDate)) out.recentDate = r.recentDate;
  for (const k of ["watch", "terrain"]) if (typeof r[k] === "string") out[k] = r[k].slice(0, 60);
  if (Array.isArray(r.plan)) {
    const plan = r.plan
      .filter((s) => s && Number.isInteger(s.weekday) && s.weekday >= 0 && s.weekday <= 6 && TYPES[s.type])
      .map((s) => ({ weekday: s.weekday, type: s.type, moment: String(s.moment || "").slice(0, 20) }));
    if (plan.length) out.plan = plan;
  }
  out.plan = [...out.plan].sort((a, b) => ((a.weekday + 6) % 7) - ((b.weekday + 6) % 7));
  return out;
}

const newId = () => `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

// Renvoie { run } ou { error }. Rejette ce qui n'est pas plausible (unités erronées, etc.).
function validateRun(raw, now = new Date(), futureDays = 0) {
  if (!raw || typeof raw !== "object") return { error: "Séance illisible." };
  const date = parseDate(raw.date);
  if (!date) return { error: "Date invalide." };
  if (dayDiff(now, date) > futureDays) return { error: "La date est dans le futur." };
  if (!inRange(raw.distanceKm, 0.2, 200)) return { error: "Distance invalide (0,2 à 200 km)." };
  if (!inRange(raw.durationSec, 60, 172800)) return { error: "Durée invalide." };
  const pace = raw.durationSec / raw.distanceKm;
  if (!inRange(pace, 150, 1200)) return { error: `Allure ${fmtPace(pace)}/km peu plausible : vérifie distance et durée.` };
  const opt = (v, lo, hi) => (inRange(v, lo, hi) ? v : null);
  return {
    run: {
      id: raw.id ? String(raw.id) : newId(),
      date: raw.date,
      time: /^\d{2}:\d{2}$/.test(raw.time || "") ? raw.time : null,
      type: TYPES[raw.type] ? raw.type : "other",
      distanceKm: Math.round(raw.distanceKm * 1000) / 1000,
      durationSec: Math.round(raw.durationSec),
      avgHr: opt(raw.avgHr, 40, 230),
      elevM: opt(raw.elevM, 0, 10000),
      rpe: opt(raw.rpe, 1, 10),
      repPaceSec: opt(raw.repPaceSec, 120, 900),
      vo2: opt(raw.vo2, 20, 95),
      note: String(raw.note || "").slice(0, 200),
      source: SOURCES[raw.source] ? raw.source : "manual",
      edited: raw.edited === true,
    },
  };
}

const byNewest = (a, b) => (a.date + (a.time || "")) < (b.date + (b.time || "")) ? 1 : -1;

function cleanRuns(list, now = new Date()) {
  const runs = [];
  let rejected = 0;
  for (const raw of Array.isArray(list) ? list : []) {
    // Tolérance de 2 jours : un voyage vers l'ouest ne doit pas effacer la séance du jour.
    const { run } = validateRun(raw, now, 2);
    if (run) runs.push(run);
    else rejected++;
  }
  return { runs: runs.sort(byNewest), rejected };
}

// Les exemples ne sont jamais mélangés aux vraies séances.
function activeRuns(all) {
  const real = all.filter((r) => r.source !== "sample");
  return real.length ? { runs: real, demo: false } : { runs: all, demo: all.length > 0 };
}

// Fusion d'un import : même identifiant, ou même jour et distance proche (≤ 3 %).
// Les mesures Garmin remplacent la saisie manuelle ; type, ressenti et note sont gardés.
function mergeRuns(existing, incoming) {
  const out = existing.map((r) => ({ ...r }));
  const used = new Set();
  let added = 0, updated = 0, skipped = 0;
  for (const inc of incoming) {
    let i = out.findIndex((r) => r.id === inc.id);
    if (i < 0) {
      i = out.findIndex((r) => !used.has(r.id) && r.source !== "sample" && inc.source !== "sample" &&
        r.date === inc.date && Math.abs(r.distanceKm - inc.distanceKm) <= 0.03 * inc.distanceKm &&
        !(r.time && inc.time && r.time !== inc.time));
    }
    if (i < 0) {
      out.push({ ...inc });
      used.add(inc.id);
      added++;
      continue;
    }
    const old = out[i];
    if (isMeasured(inc) && (!isMeasured(old) || (inc.source === "garmin-api" && old.source === "garmin-csv"))) {
      out[i] = {
        ...inc, type: old.type, rpe: old.rpe, repPaceSec: old.repPaceSec, note: old.note || inc.note,
        avgHr: inc.avgHr || old.avgHr, elevM: inc.elevM == null ? old.elevM : inc.elevM, vo2: inc.vo2 || old.vo2,
      };
      updated++;
    } else skipped++;
    used.add(out[i].id);
  }
  return { runs: out.sort(byNewest), added, updated, skipped };
}

// ───────────────────────── Statistiques ─────────────────────────

function totals(runs) {
  const km = runs.reduce((s, r) => s + r.distanceKm, 0);
  const sec = runs.reduce((s, r) => s + r.durationSec, 0);
  // Allure moyenne pondérée : temps total / distance totale.
  return { count: runs.length, km, sec, pace: km ? sec / km : null };
}
const between = (runs, from, to) => runs.filter((r) => r.date >= isoDate(from) && r.date <= isoDate(to));
const paceOf = (r) => r.durationSec / r.distanceKm;

function weeklyHistory(runs, now, weeks) {
  const out = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const start = addDays(mondayOf(now), -7 * i);
    out.push({ start, ...totals(between(runs, start, addDays(start, 6))) });
  }
  return out;
}

// Forme actuelle sur la distance objectif. Priorité au meilleur résultat « Course / test »
// des 120 derniers jours (formule de Riegel si la distance diffère), sinon temps déclaré.
function currentForm(profile, runs, now) {
  const G = profile.goalKm;
  const tests = runs.filter((r) => r.type === "race" && r.distanceKm >= G * 0.6 && r.distanceKm <= G * 2.2 &&
    dayDiff(parseDate(r.date), now) <= 120);
  let best = null;
  for (const r of tests) {
    const sec = r.durationSec * Math.pow(G / r.distanceKm, 1.06);
    if (!best || sec < best.sec) {
      best = { sec, date: r.date, estimated: Math.abs(r.distanceKm - G) > 0.04 * G, source: r.source };
    }
  }
  if (best) return best;
  if (profile.recentSec) return { sec: profile.recentSec, date: profile.recentDate, estimated: false, source: "declared" };
  return null;
}

function vo2Info(profile, runs) {
  const r = runs.find((x) => x.vo2);
  if (r) return { value: r.vo2, label: sourceLabel(r), reference: false };
  return { value: profile.vo2max, label: "RÉFÉRENCE", reference: true };
}

// ───────────────────────── Logique coach ─────────────────────────

const LADDER = [
  { reps: 6, m: 400, rec: 200, recTxt: "1'15 trot", off: -8 },
  { reps: 8, m: 400, rec: 200, recTxt: "1'15 trot", off: -8 },
  { reps: 5, m: 800, rec: 300, recTxt: "2' trot", off: -2 },
  { reps: 4, m: 1000, rec: 400, recTxt: "2'30 trot", off: 0 },
  { reps: 5, m: 1000, rec: 400, recTxt: "2'30 trot", off: 0 },
  { reps: 3, m: 1600, rec: 400, recTxt: "3' trot", off: 3 },
];

const goalPace = (p) => ({ lo: p.goalMinSec / p.goalKm, hi: p.goalMaxSec / p.goalKm });

// Une séance fractionnée fait progresser d'un cran, sauf si l'allure des répétitions
// a été saisie et qu'elle est nettement plus lente que la cible : on la répète.
function ladderIndex(profile, runs) {
  let n = 0;
  const hi = goalPace(profile).hi;
  for (const r of runs) if (r.type === "intervals" && !(r.repPaceSec && r.repPaceSec > hi + 8)) n++;
  return n < LADDER.length ? n : 2 + ((n - LADDER.length) % 4);
}

function easyPace(profile, form) {
  const ref = form ? form.sec / profile.goalKm : goalPace(profile).hi;
  const r5 = (x) => Math.round(x / 5) * 5;
  return { lo: r5(ref + 60), hi: r5(ref + 100) };
}

// Faut-il alléger la prochaine séance ?
function loadState(runs, now) {
  if (!runs.length) return { factor: 1, reason: null };
  const gap = dayDiff(parseDate(runs[0].date), now);
  if (gap >= 10) return { factor: 0.75, reason: "gap", gap };
  const hard = runs.slice(0, 2).filter((r) => r.type !== "race" && r.rpe);
  if (hard[0] && hard[0] === runs[0] && (hard[0].rpe >= 9 || (hard[1] && hard[0].rpe >= 8 && hard[1].rpe >= 8))) {
    return { factor: 0.8, reason: "fatigue", gap };
  }
  const last7 = totals(between(runs, addDays(now, -6), now)).km;
  const prev = [1, 2, 3].map((i) => totals(between(runs, addDays(now, -6 - 7 * i), addDays(now, -7 * i))).km);
  const active = prev.filter((x) => x > 0);
  const mean = active.reduce((s, x) => s + x, 0) / (active.length || 1);
  if (active.length >= 2 && last7 > mean * 1.4 && last7 - mean > 3) {
    return { factor: 0.8, reason: "spike", gap, pct: Math.round((last7 / mean - 1) * 100) };
  }
  return { factor: 1, reason: null, gap };
}

function buildWorkout(session, profile, runs, now) {
  const form = currentForm(profile, runs, now);
  const load = loadState(runs, now);
  const g = goalPace(profile);
  if (session.type === "intervals") {
    const s = LADDER[ladderIndex(profile, runs)];
    const reps = load.factor < 1 ? Math.max(2, Math.floor(s.reps * load.factor)) : s.reps;
    // Si la forme actuelle est loin de l'objectif, on travaille à l'allure du moment.
    const cur = form ? form.sec / profile.goalKm : null;
    const far = cur && cur > g.hi + 15;
    const lo = (far ? cur - 10 : g.lo) + s.off, hi = (far ? cur : g.hi) + s.off;
    const km = 2 + (reps * s.m + (reps - 1) * s.rec) / 1000 + 1;
    return {
      type: "intervals", title: `${reps} × ${s.m} m`, km: Math.round(km * 10) / 10, paceLo: lo, paceHi: hi,
      paceNote: "allure des répétitions", adapted: load.factor < 1,
      steps: ["2 km d'échauffement facile", `${reps} × ${s.m} m à ${fmtRange(lo, hi)}/km`, `Récupération ${s.recTxt}`, "1 km de retour au calme"],
    };
  }
  if (session.type === "race") {
    return {
      type: "race", title: `Test ${fmtKm(profile.goalKm)} km`, km: profile.goalKm, paceLo: g.lo, paceHi: g.hi,
      paceNote: "allure objectif", adapted: false, steps: ["Échauffement 15 min", `${fmtKm(profile.goalKm)} km à ${fmtRange(g.lo, g.hi)}/km`],
    };
  }
  const e = easyPace(profile, form);
  const past = runs.filter((r) => r.type === "endurance").slice(0, 2);
  let km = profile.enduranceStartKm;
  if (past.length) {
    const avg = totals(past).km / past.length;
    km = Math.min(avg * 1.1, Math.max(...past.map((r) => r.distanceKm)) + 1);
  }
  km = Math.min(profile.enduranceMaxKm, Math.max(3, km * load.factor));
  km = Math.round(km * 2) / 2;
  return {
    type: session.type, title: session.type === "endurance" ? "Endurance" : "Footing", km, paceLo: e.lo, paceHi: e.hi,
    paceNote: "allure facile", adapted: load.factor < 1,
    steps: [`${fmtKm(km)} km à ${fmtRange(e.lo, e.hi)}/km`, "Aisance respiratoire : tu dois pouvoir parler", "En côte : garde l'effort, pas l'allure"],
  };
}

function nextSession(profile, runs, now) {
  const today = isoDate(now);
  for (let d = 0; d < 15; d++) {
    const date = addDays(now, d);
    const monday = isoDate(mondayOf(date));
    for (const s of profile.plan) {
      if (s.weekday !== date.getDay()) continue;
      if (d === 0 && runs.some((r) => r.date === today)) continue;
      // Déjà faite plus tôt cette semaine (ex. fractionné avancé au lundi) ?
      const planned = profile.plan.filter((x) => x.type === s.type && (x.weekday + 6) % 7 <= (s.weekday + 6) % 7).length;
      if (runs.filter((r) => r.type === s.type && r.date >= monday && r.date <= today).length >= planned) continue;
      return { ...buildWorkout(s, profile, runs, now), date, days: d, moment: s.moment };
    }
  }
  return null;
}

function weekProgress(profile, runs, now) {
  const start = mondayOf(now);
  const done = totals(between(runs, start, now));
  // Objectif figé au lundi, pour ne pas bouger au fil de la semaine.
  const before = runs.filter((r) => r.date < isoDate(start));
  const auto = profile.plan.reduce((s, x) => s + buildWorkout(x, profile, before, start).km, 0);
  const targetKm = profile.weeklyKm || Math.round(auto);
  return { km: done.km, count: done.count, targetKm, targetCount: profile.plan.length, auto: !profile.weeklyKm };
}

// Liste triée par priorité ; le widget affiche les premières.
function recommendations(profile, runs, now) {
  const out = [];
  const add = (level, title, text) => out.push({ level, title, text });
  if (!runs.length) {
    add("info", "Bienvenue", "Enregistre ta première séance.");
    return out;
  }
  const load = loadState(runs, now), form = currentForm(profile, runs, now), g = goalPace(profile);
  if (load.reason === "gap") add("warn", "Reprise en douceur", `${load.gap} jours sans course, séance allégée.`);
  if (load.reason === "fatigue") add("warn", "Priorité récupération", "Prochaine séance allégée.");
  if (load.reason === "spike") add("warn", "Charge en forte hausse", `+${load.pct} %, séance allégée.`);

  const lastEasy = runs.find((r) => r.type === "endurance");
  if (lastEasy && dayDiff(parseDate(lastEasy.date), now) <= 21) {
    const e = easyPace(profile, form);
    const tooHard = profile.hrMax && lastEasy.avgHr
      ? lastEasy.avgHr > 0.8 * profile.hrMax
      : paceOf(lastEasy) < e.lo - 10;
    if (tooHard) add("warn", "Ralentis l'endurance", `${fmtPace(paceOf(lastEasy))}/km, vise ${fmtRange(e.lo, e.hi)}.`);
  }
  const lastInt = runs.find((r) => r.type === "intervals");
  if (lastInt && lastInt.repPaceSec) {
    if (lastInt.repPaceSec > g.hi + 8) add("info", "Consolide le fractionné", `${fmtPace(lastInt.repPaceSec)}/km, séance à refaire.`);
    else if (lastInt.repPaceSec < g.lo - 15) add("info", "Fractionné trop rapide", `${fmtPace(lastInt.repPaceSec)}/km, vise ${fmtRange(g.lo, g.hi)}.`);
  }
  if (!form) {
    add("info", "Référence manquante", `Renseigne ton temps sur ${fmtKm(profile.goalKm)} km.`);
  } else {
    const gap = form.sec - profile.goalMaxSec;
    if (gap <= 0) add("good", "Objectif à portée", `${fmtDuration(form.sec)} ${form.estimated ? "estimé" : "réalisé"} sur ${fmtKm(profile.goalKm)} km.`);
    else add("info", "Cap sur l'objectif", `Encore ${fmtDuration(gap).replace(/^0:/, "")}${gap < 60 ? " s" : ""} à gagner sur ${fmtKm(profile.goalKm)} km.`);
    if (form.date && dayDiff(parseDate(form.date), now) > 42) add("info", "Fais le point", "Référence ancienne, programme un test.");
  }
  const w = weekProgress(profile, runs, now);
  if (w.count >= w.targetCount) add("good", "Semaine validée", "Séances faites, récupère bien.");
  if (/vallon|c[oô]te|colline|hill/i.test(profile.terrain)) add("info", "Terrain vallonné", "Garde l'effort, pas l'allure.");
  const rank = { warn: 0, good: 1, info: 1 };
  return out.map((r, i) => ({ r, i })).sort((a, b) => rank[a.r.level] - rank[b.r.level] || a.i - b.i).map((x) => x.r);
}

// Tout ce que le widget affiche, calculé en un seul endroit.
function buildModel(profile, allRuns, now = new Date()) {
  const { runs, demo } = activeRuns(allRuns);
  return {
    profile, demo, now,
    runs,
    last: runs[0] || null,
    form: currentForm(profile, runs, now),
    vo2: vo2Info(profile, runs),
    month: totals(between(runs, addDays(now, -27), now)),
    all: totals(runs),
    weeks: weeklyHistory(runs, now, 6),
    week: weekProgress(profile, runs, now),
    next: nextSession(profile, runs, now),
    advice: recommendations(profile, runs, now),
    goal: goalPace(profile),
  };
}

// Prochain rafraîchissement demandé à iOS : dans 3 h, ou juste après minuit
// (« Demain » doit devenir « Aujourd'hui »).
function nextRefresh(now = new Date()) {
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 1);
  return new Date(Math.min(midnight.getTime(), now.getTime() + 3 * 3600000));
}

// ───────────────────────── Données d'exemple ─────────────────────────

function sampleRuns(now = new Date()) {
  const mon = mondayOf(now);
  const rows = [
    // semaines avant aujourd'hui, jour (0 = lundi), type, km, durée, FC, D+, ressenti, allure répétitions
    [5, 1, "intervals", 6.4, 2245, 158, 52, 7, 296],
    [5, 5, "endurance", 6.5, 2535, 143, 78, 4, null],
    [4, 1, "intervals", 7.6, 2640, 160, 60, 7, 293],
    [4, 5, "endurance", 7.0, 2709, 142, 84, 4, null],
    [3, 1, "intervals", 8.2, 2829, 161, 66, 8, 297],
    [3, 5, "race", 5.0, 1538, 172, 41, 9, null],
    [2, 1, "intervals", 8.2, 2805, 159, 63, 7, 295],
    [2, 5, "endurance", 7.5, 2888, 141, 92, 4, null],
    [1, 1, "intervals", 9.6, 3264, 162, 70, 8, 296],
    [1, 5, "endurance", 8.0, 3064, 142, 96, 5, null],
  ];
  return rows.map(([w, d, type, km, sec, hr, elev, rpe, rep], i) => validateRun({
    id: `sample-${i + 1}`, date: isoDate(addDays(mon, d - 7 * w)), type, distanceKm: km, durationSec: sec,
    avgHr: hr, elevM: elev, rpe, repPaceSec: rep, note: "Donnée fictive", source: "sample",
  }, now).run).sort(byNewest);
}

// ───────────────────────── Stockage (Scriptable FileManager) ─────────────────────────

const FILES = { profile: "profile.json", runs: "workouts.json" };

function store(fm = FileManager.local()) {
  const dir = fm.joinPath(fm.documentsDirectory(), "RunningCoach");
  const path = (n) => fm.joinPath(dir, n);
  const tryParse = (p) => {
    if (!fm.fileExists(p)) return { state: "missing" };
    try {
      const v = JSON.parse(fm.readString(p));
      if (v && typeof v === "object") return { state: "ok", value: v };
    } catch (e) { /* fichier corrompu : traité par l'appelant */ }
    return { state: "corrupt" };
  };
  const read = (name) => {
    const main = tryParse(path(name));
    if (main.state === "ok") return main;
    const bak = tryParse(path(name + ".bak"));
    if (bak.state === "ok") return { state: "recovered", value: bak.value };
    return main;
  };
  const write = (name, value) => {
    if (!fm.fileExists(dir)) fm.createDirectory(dir, true);
    const main = tryParse(path(name));
    // On ne remplace jamais une sauvegarde saine par un fichier corrompu.
    if (main.state === "ok") fm.writeString(path(name + ".bak"), fm.readString(path(name)));
    if (main.state === "corrupt") fm.writeString(path(name + ".corrupt"), fm.readString(path(name)) || "");
    fm.writeString(path(name), JSON.stringify(value, null, 2));
    if (tryParse(path(name)).state !== "ok") throw new Error(`Écriture de ${name} impossible.`);
  };
  return {
    dir,
    load(now = new Date()) {
      const p = read(FILES.profile), r = read(FILES.runs);
      const { runs, rejected } = cleanRuns(r.value && r.value.runs, now);
      const warnings = [];
      if (p.state === "corrupt") warnings.push("Réglages illisibles : valeurs par défaut.");
      if (r.state === "corrupt") warnings.push("Historique illisible.");
      if (p.state === "recovered" || r.state === "recovered") warnings.push("Données restaurées depuis la sauvegarde.");
      if (rejected) warnings.push(`${rejected} séance(s) invalide(s) ignorée(s).`);
      return { profile: normalizeProfile(p.value), runs, warnings, initialized: p.state !== "missing" };
    },
    saveProfile(p) { write(FILES.profile, normalizeProfile(p)); },
    saveRuns(runs) { write(FILES.runs, { schema: 1, updatedAt: new Date().toISOString(), runs: [...runs].sort(byNewest) }); },
  };
}

const exportBackup = (profile, runs) => JSON.stringify({ app: "RunningCoach", schema: 1, exportedAt: new Date().toISOString(), profile, runs }, null, 2);

function parseBackup(text, now = new Date()) {
  let v;
  try { v = JSON.parse(text); } catch (e) { throw new Error("Ce fichier n'est pas un JSON valide."); }
  if (!v || v.app !== "RunningCoach" || !Array.isArray(v.runs)) throw new Error("Ce fichier n'est pas une sauvegarde RunningCoach.");
  return { profile: v.profile ? normalizeProfile(v.profile) : null, ...cleanRuns(v.runs, now) };
}

// ───────────────────────── Imports ─────────────────────────
// Contrat d'un importeur : produire des séances { ..., source } passées par validateRun,
// puis mergeRuns. Pour ajouter une source : une entrée dans SOURCES et une fonction de conversion.

const strip = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[’`]/g, "'").toLowerCase().trim();

function guessType(title, date, profile) {
  const t = strip(title);
  if (/interval|fraction|\bvma\b|repet|\d+\s*x\s*\d+/.test(t)) return "intervals";
  if (/\brace\b|\btest\b|competition|parkrun/.test(t)) return "race";
  if (/endurance|footing|sortie longue|long run|\beasy\b/.test(t)) return "endurance";
  const s = profile.plan.find((x) => x.weekday === date.getDay());
  return s ? s.type : "other";
}
const isRunning = (t) => /running|\brun\b|course a pied|course sur tapis|trail|jogging/.test(strip(t).replace(/_/g, " "));

function parseCsv(text) {
  const src = String(text).replace(/^\ufeff/, "");
  const first = src.split(/\r?\n/, 1)[0];
  const sep = first.split(";").length > first.split(",").length ? ";" : ",";
  const rows = [];
  let row = [], cell = "", quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === sep) { row.push(cell); cell = ""; }
    else if (c === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
    else if (c !== "\r") cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}

const CSV_COLS = {
  type: ["activity type", "type d'activite"],
  date: ["date"],
  title: ["title", "titre"],
  distance: ["distance"],
  time: ["time", "duree", "temps"],
  hr: ["avg hr", "average hr", "fc moyenne", "fc moy.", "frequence cardiaque moyenne"],
  ascent: ["total ascent", "elev gain", "ascension totale", "gain d'altitude", "gain altitude"],
};

// CSV « Exporter au format CSV » de la liste d'activités Garmin Connect web (en-têtes EN ou FR).
function runsFromGarminCsv(text, profile, { miles = false, now = new Date() } = {}) {
  const rows = parseCsv(text);
  const head = (rows.shift() || []).map(strip);
  const col = {};
  for (const [k, names] of Object.entries(CSV_COLS)) col[k] = names.map((n) => head.indexOf(n)).find((i) => i >= 0);
  const missing = ["date", "distance", "time"].filter((k) => col[k] === undefined);
  if (missing.length) throw new Error(`Colonnes introuvables (${missing.join(", ")}). Utilise l'export CSV de la liste d'activités Garmin Connect.`);
  const runs = [];
  let ignored = 0, rejected = 0;
  for (const r of rows) {
    const get = (k) => (col[k] === undefined ? "" : (r[col[k]] || "").trim());
    if (col.type !== undefined && !isRunning(get("type"))) { ignored++; continue; }
    const m = /^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}))?/.exec(get("date"));
    const date = m && parseDate(m[1]);
    const dist = parseNumber(get("distance"));
    if (!date || dist === null) { rejected++; continue; }
    // « 1,024 » m de dénivelé = mille vingt-quatre.
    const asc = parseNumber(get("ascent").replace(/^(\d+)[.,](\d{3})$/, "$1$2"));
    const res = validateRun({
      id: `garmin-${m[1]}-${(m[2] || "").replace(":", "")}-${Math.round(dist * 100)}`,
      date: m[1], time: m[2], type: guessType(get("title"), date, profile),
      distanceKm: miles ? dist * 1.609344 : dist, durationSec: parseDuration(get("time").replace(/[.,]\d+$/, (x) => (get("time").includes(":") ? "" : x))),
      avgHr: parseNumber(get("hr")), elevM: asc === null ? null : Math.round(miles ? asc * 0.3048 : asc),
      note: get("title"), source: "garmin-csv",
    }, now);
    if (res.run) runs.push(res.run); else rejected++;
  }
  return { runs, ignored, rejected };
}

// ───────────────────────── Garmin Connect Personal API (expérimental) ─────────────────────────
// API officielle, lecture seule, pour ses propres données. Hôte, jeton et chemin sont documentés
// par Garmin (FAQ Personal API et client officiel garmin/connect-personal-api-python).
// Les NOMS DE CHAMPS de la réponse n'ont pas pu être vérifiés dans la documentation : la
// conversion exige des unités plausibles et refuse tout ce qu'elle ne reconnaît pas.

const GARMIN = {
  host: "https://personal.connectapi.garmin.com",
  token: "/personalapitoken-service/personal-api/personal-api-key/token",
  activities: "/activitylist-service/activities/search/activities",
  keychain: "RunningCoach.garminPersonalApiKey",
};

function runFromGarminActivity(a, profile, now = new Date()) {
  const type = a && a.activityType && (a.activityType.typeKey || a.activityType);
  if (!isRunning(type)) return { ignored: true };
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})/.exec(a.startTimeLocal || "");
  if (!m || !a.activityId) return { error: "Format d'activité non reconnu." };
  return validateRun({
    id: `garmin-api-${a.activityId}`, date: m[1], time: m[2],
    type: guessType(a.activityName, parseDate(m[1]) || now, profile),
    distanceKm: a.distance / 1000, durationSec: a.duration, avgHr: a.averageHR, elevM: a.elevationGain,
    vo2: a.vO2MaxValue, note: a.activityName, source: "garmin-api",
  }, now);
}

async function garminRequest(url, method, auth) {
  const req = new Request(url);
  req.method = method;
  req.timeoutInterval = 20;
  req.headers = { Authorization: auth, Accept: "application/json, */*" };
  const text = await req.loadString();
  const status = req.response ? req.response.statusCode : 0;
  if (status === 401 || status === 403) throw new Error(`Accès refusé par Garmin (${status}). Clé expirée ou révoquée ?`);
  if (status === 429) throw new Error("Limite de requêtes Garmin atteinte. Réessaie plus tard.");
  if (status < 200 || status >= 300) throw new Error(`Réponse Garmin inattendue (${status}).`);
  try { return JSON.parse(text); } catch (e) { throw new Error("Réponse Garmin illisible."); }
}

async function fetchGarminRuns(apiKey, profile, limit = 20) {
  const t = await garminRequest(GARMIN.host + GARMIN.token, "POST", `ApiKey ${apiKey}`);
  const token = t && (t.access_token || t.accessToken);
  if (!token) throw new Error("Jeton Garmin absent de la réponse : format de l'API différent de celui attendu.");
  const list = await garminRequest(`${GARMIN.host}${GARMIN.activities}?start=0&limit=${limit}`, "GET", `Bearer ${token}`);
  if (!Array.isArray(list)) throw new Error("Liste d'activités Garmin dans un format inattendu.");
  const runs = [];
  let ignored = 0, rejected = 0;
  for (const a of list) {
    const res = runFromGarminActivity(a, profile);
    if (res.run) runs.push(res.run); else if (res.ignored) ignored++; else rejected++;
  }
  return { runs, ignored, rejected };
}

// URL Scriptable : scriptable:///run/<nom>?param=valeur
function scriptUrl(name, params = {}) {
  const q = Object.entries(params).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&");
  return `scriptable:///run/${encodeURIComponent(name)}${q ? "?" + q : ""}`;
}

module.exports = {
  VERSION, SCRIPTS, JOURS, TYPES, SOURCES, DEFAULT_PROFILE, GARMIN,
  isoDate, parseDate, addDays, dayDiff, mondayOf, shortDate, relativeDay,
  fmtPace, fmtRange, fmtDuration, fmtKm, parseNumber, parseDuration,
  normalizeProfile, validateRun, cleanRuns, activeRuns, mergeRuns, sourceLabel, isMeasured, inRange,
  totals, weeklyHistory, currentForm, buildWorkout, nextSession, weekProgress, recommendations, loadState,
  buildModel, nextRefresh, goalPace, paceOf, sampleRuns, store, exportBackup, parseBackup,
  parseCsv, runsFromGarminCsv, runFromGarminActivity, fetchGarminRuns, scriptUrl,
};
