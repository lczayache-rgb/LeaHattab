// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: green; icon-glyph: running;

// RunningCoach — widget iOS (Small / Medium / Large) et tableau de bord.
// Nécessite RunningCoach-Core dans le même dossier Scriptable.

const C = {
  navy: new Color("#101D29"), navy2: new Color("#0B151E"), card: new Color("#1B2C3B"),
  lime: new Color("#B5F54A"), white: new Color("#FFFFFF"), grey: new Color("#9AACBA"),
  track: new Color("#2C4153"), amber: new Color("#FFC24B"),
};
const PAD = 14;

// ───────────── Briques d'interface ─────────────

function txt(parent, value, font, color = C.white, scale = 0.7) {
  const t = parent.addText(String(value));
  t.font = font;
  t.textColor = color;
  t.lineLimit = 1;
  t.minimumScaleFactor = scale;
  return t;
}
const label = (parent, value, color = C.grey) => txt(parent, value, Font.semiboldSystemFont(9), color);
const big = (n) => Font.boldRoundedSystemFont(n);

function row(parent, spacing = 0) {
  const s = parent.addStack();
  s.layoutHorizontally();
  s.centerAlignContent();
  s.spacing = spacing;
  return s;
}
function card(parent, w, h, url) {
  const s = parent.addStack();
  s.layoutVertically();
  s.size = new Size(w, h);
  s.backgroundColor = C.card;
  s.cornerRadius = 12;
  s.setPadding(8, 10, 8, 10);
  if (url) s.url = url;
  return s;
}
// Provenance de la donnée : plein vert = mesurée par Garmin, contour gris = saisie, ambre = fictive.
function badge(parent, text, kind) {
  const color = { garmin: C.navy, sample: C.navy }[kind] || C.grey;
  const s = parent.addStack();
  s.setPadding(1, 5, 1, 5);
  s.cornerRadius = 5;
  if (kind === "garmin") s.backgroundColor = C.lime;
  else if (kind === "sample") s.backgroundColor = C.amber;
  else { s.borderColor = C.grey; s.borderWidth = 0.7; }
  txt(s, text, Font.boldSystemFont(7), color);
}
function runBadge(core, parent, run) {
  badge(parent, core.sourceLabel(run), run.source === "sample" ? "sample" : core.isMeasured(run) ? "garmin" : "manual");
}

function progressBar(parent, w, h, ratio, color = C.lime) {
  const ctx = new DrawContext();
  ctx.size = new Size(w, h);
  ctx.opaque = false;
  ctx.respectScreenScale = true;
  const bar = (width, c) => {
    const p = new Path();
    p.addRoundedRect(new Rect(0, 0, width, h), h / 2, h / 2);
    ctx.addPath(p);
    ctx.setFillColor(c);
    ctx.fillPath();
  };
  bar(w, C.track);
  const r = Math.max(0, Math.min(1, ratio || 0));
  if (r > 0) bar(Math.max(h, w * r), color);
  const img = parent.addImage(ctx.getImage());
  img.imageSize = new Size(w, h);
}

// Volume des 6 dernières semaines ; la semaine en cours est en vert.
function weekChart(core, parent, weeks, w, h) {
  const ctx = new DrawContext();
  ctx.size = new Size(w, h);
  ctx.opaque = false;
  ctx.respectScreenScale = true;
  const slot = w / weeks.length, top = 11, foot = 10, max = Math.max(1, ...weeks.map((x) => x.km));
  ctx.setTextAlignedCenter();
  weeks.forEach((wk, i) => {
    const current = i === weeks.length - 1;
    const bh = Math.max(2, (h - top - foot) * (wk.km / max));
    const p = new Path();
    p.addRoundedRect(new Rect(i * slot + 4, h - foot - bh, slot - 8, bh), Math.min(3, bh / 2), Math.min(3, bh / 2));
    ctx.addPath(p);
    ctx.setFillColor(current ? C.lime : new Color("#5F7C93"));
    ctx.fillPath();
    ctx.setFont(Font.semiboldSystemFont(8));
    ctx.setTextColor(current ? C.lime : C.white);
    ctx.drawTextInRect(wk.km ? String(Math.round(wk.km)) : "0", new Rect(i * slot, h - foot - bh - 11, slot, 10));
    ctx.setFont(Font.systemFont(7));
    ctx.setTextColor(C.grey);
    ctx.drawTextInRect(current ? "auj." : `S-${weeks.length - 1 - i}`, new Rect(i * slot, h - 9, slot, 9));
  });
  const img = parent.addImage(ctx.getImage());
  img.imageSize = new Size(w, h);
}

function base() {
  const w = new ListWidget();
  const g = new LinearGradient();
  g.colors = [C.navy, C.navy2];
  g.locations = [0, 1];
  w.backgroundGradient = g;
  w.setPadding(PAD, PAD, PAD, PAD);
  return w;
}

// Dimensions des widgets selon la largeur d'écran (points). En cas d'écran inconnu,
// on prend le modèle connu immédiatement plus étroit.
function widgetSizes() {
  const s = Device.screenSize();
  const width = Math.min(s.width, s.height), height = Math.max(s.width, s.height);
  const table = [
    [428, 170, 364, 382], [414, height > 800 ? 169 : 159, height > 800 ? 360 : 348, height > 800 ? 379 : 357],
    [390, 158, 338, 354], [375, height > 700 ? 155 : 148, height > 700 ? 329 : 321, height > 700 ? 345 : 324],
    [0, 141, 292, 311],
  ];
  const [, small, medium, large] = table.find((t) => width >= t[0]);
  return { small, medium, large };
}

// ───────────── Mises en page ─────────────

const when = (core, n) => `${core.relativeDay(n.days)}${n.moment ? " · " + n.moment : ""}`;

function smallWidget(core, m) {
  const w = base();
  w.url = core.scriptUrl(core.SCRIPTS.entry, { action: "add" }); // Small : une seule zone tactile
  const n = m.next;
  const head = row(w);
  label(head, "PROCHAINE SÉANCE", C.lime);
  if (m.demo) { head.addSpacer(); badge(head, "EX.", "sample"); }
  w.addSpacer(3);
  if (!n) {
    txt(w, "Aucune séance planifiée", Font.semiboldSystemFont(13));
    return w;
  }
  txt(w, core.shortDate(n.date), Font.semiboldSystemFont(12));
  txt(w, when(core, n), Font.systemFont(10), C.grey);
  w.addSpacer();
  txt(w, n.title, big(20));
  w.addSpacer(3);
  const d = row(w, 3);
  txt(d, core.fmtKm(n.km), big(24));
  txt(d, "km", Font.semiboldSystemFont(11), C.grey);
  txt(w, `${core.fmtRange(n.paceLo, n.paceHi)} /km`, Font.boldSystemFont(13), C.lime);
  return w;
}

function weeklyBlock(core, parent, m, width) {
  const r = row(parent, 4);
  label(r, "SEMAINE");
  r.addSpacer();
  txt(r, `${core.fmtKm(m.week.km)} / ${core.fmtKm(m.week.targetKm)} km`, Font.semiboldSystemFont(10));
  txt(r, `· ${m.week.count}/${m.week.targetCount} séances`, Font.systemFont(10), C.grey);
  parent.addSpacer(4);
  progressBar(parent, width, 6, m.week.km / m.week.targetKm);
}

function mediumWidget(core, m, size) {
  const w = base();
  w.url = core.scriptUrl(core.SCRIPTS.widget, { view: "large" });
  const W = size.medium - 2 * PAD, H = size.small - 2 * PAD, gap = 8;
  const colR = Math.floor(W * 0.44), colL = W - colR - gap, h = H - 30;
  const top = row(w, gap);

  const left = top.addStack();
  left.layoutVertically();
  left.size = new Size(colL, h);
  const head = row(left, 5);
  label(head, "DERNIÈRE COURSE");
  if (m.last) runBadge(core, head, m.last);
  head.addSpacer();
  left.addSpacer(2);
  if (m.last) {
    const d = row(left, 3);
    txt(d, core.fmtKm(m.last.distanceKm, 2), big(26));
    txt(d, "km", Font.semiboldSystemFont(11), C.grey);
    d.addSpacer();
    const p = row(left, 4);
    txt(p, `${core.fmtPace(core.paceOf(m.last))} /km`, Font.boldSystemFont(13), C.lime);
    txt(p, core.fmtDuration(m.last.durationSec), Font.systemFont(11), C.grey);
    p.addSpacer();
  } else {
    txt(left, "Aucune course", Font.semiboldSystemFont(15));
    txt(left, "Touche la carte pour saisir", Font.systemFont(10), C.grey);
  }
  left.addSpacer();
  const v = row(left, 4);
  txt(v, "VO2 max", Font.systemFont(10), C.grey);
  txt(v, m.vo2.value || "–", Font.boldSystemFont(12));
  if (m.vo2.value) txt(v, m.vo2.reference ? "réf." : m.vo2.label.toLowerCase(), Font.systemFont(9), C.grey);
  v.addSpacer();

  const c = card(top, colR, h, core.scriptUrl(core.SCRIPTS.entry, { action: "add" }));
  label(c, "PROCHAINE SÉANCE", C.lime);
  if (m.next) {
    txt(c, when(core, m.next), Font.systemFont(10), C.grey);
    c.addSpacer();
    txt(c, m.next.title, big(17));
    txt(c, `${core.fmtKm(m.next.km)} km`, Font.semiboldSystemFont(12));
    txt(c, `${core.fmtRange(m.next.paceLo, m.next.paceHi)} /km`, Font.boldSystemFont(11), C.lime);
  } else txt(c, "Aucune", Font.semiboldSystemFont(13));

  w.addSpacer();
  weeklyBlock(core, w, m, W);
  return w;
}

function statTile(parent, w, h, name, value, unit) {
  const c = card(parent, w, h);
  c.setPadding(5, 8, 5, 6);
  txt(c, name, Font.semiboldSystemFont(8), C.grey);
  c.addSpacer(1);
  const r = row(c, 2);
  txt(r, value, big(15), C.white, 0.6);
  if (unit) txt(r, unit, Font.systemFont(8), C.grey, 0.6);
  r.addSpacer();
}

function largeWidget(core, m, size) {
  const w = base();
  w.url = core.scriptUrl(core.SCRIPTS.widget, { view: "large" });
  const W = size.medium - 2 * PAD, H = size.large - 2 * PAD, gap = 6;
  const compact = H < 312;

  const head = row(w, 6);
  txt(head, "RUNNING COACH", Font.heavySystemFont(12), C.lime);
  if (m.demo) badge(head, "DÉMO", "sample");
  head.addSpacer();
  const goal = head.addStack();
  goal.url = core.scriptUrl(core.SCRIPTS.settings);
  txt(goal, `Objectif ${core.fmtKm(m.profile.goalKm)} km · ${core.fmtRange(m.goal.lo, m.goal.hi)}/km`, Font.semiboldSystemFont(10), C.grey);
  w.addSpacer(gap);

  // Dernière course
  const l = card(w, W, compact ? 46 : 52);
  l.setPadding(6, 10, 6, 10);
  const lh = row(l, 5);
  label(lh, m.last ? `DERNIÈRE COURSE · ${core.shortDate(core.parseDate(m.last.date))}` : "DERNIÈRE COURSE");
  lh.addSpacer();
  if (m.last) runBadge(core, lh, m.last);
  l.addSpacer();
  const lr = row(l, 3);
  if (m.last) {
    txt(lr, core.fmtKm(m.last.distanceKm, 2), big(20));
    txt(lr, "km", Font.systemFont(10), C.grey);
    lr.addSpacer();
    txt(lr, core.fmtPace(core.paceOf(m.last)), big(17), C.lime);
    txt(lr, "/km", Font.systemFont(10), C.grey);
    lr.addSpacer();
    txt(lr, core.fmtDuration(m.last.durationSec), big(17));
    if (m.last.avgHr) {
      lr.addSpacer();
      txt(lr, m.last.avgHr, big(17));
      txt(lr, "bpm", Font.systemFont(10), C.grey);
    }
  } else txt(lr, "Aucune course enregistrée", Font.semiboldSystemFont(13));
  w.addSpacer(gap);

  // Statistiques
  const tiles = row(w, gap), tw = Math.floor((W - 3 * gap) / 4), th = 37;
  statTile(tiles, tw, th, m.form && m.form.estimated ? `${core.fmtKm(m.profile.goalKm)} KM ESTIMÉ` : `RÉF. ${core.fmtKm(m.profile.goalKm)} KM`, m.form ? core.fmtDuration(m.form.sec) : "–");
  statTile(tiles, tw, th, m.vo2.reference ? "VO2 MAX RÉF." : "VO2 MAX", m.vo2.value || "–");
  statTile(tiles, tw, th, "4 SEMAINES", core.fmtKm(m.month.km), "km");
  statTile(tiles, tw, th, "ALLURE MOY.", core.fmtPace(m.month.pace), "/km");
  w.addSpacer(gap);

  // Historique + volume hebdomadaire
  const mid = row(w, gap), mh = compact ? 62 : 72;
  const chartW = Math.floor((W - gap) * 0.46), histW = W - gap - chartW;
  const hist = card(mid, histW, mh, core.scriptUrl(core.SCRIPTS.entry, { action: "history" }));
  hist.setPadding(6, 9, 6, 9);
  label(hist, "HISTORIQUE");
  hist.addSpacer(3);
  const past = m.runs.slice(1, 4);
  for (const r of past) {
    const x = row(hist, 4);
    const d = core.parseDate(r.date);
    const dot = x.addStack(); // provenance : vert Garmin, ambre exemple, gris saisie
    dot.size = new Size(5, 5);
    dot.cornerRadius = 2.5;
    dot.backgroundColor = r.source === "sample" ? C.amber : core.isMeasured(r) ? C.lime : C.grey;
    txt(x, `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`, Font.systemFont(10), C.grey);
    txt(x, `${core.fmtKm(r.distanceKm)} km`, Font.semiboldSystemFont(10));
    x.addSpacer();
    txt(x, `${core.fmtPace(core.paceOf(r))}/km`, Font.semiboldSystemFont(10), C.lime);
    hist.addSpacer(compact ? 1 : 3);
  }
  if (!past.length) txt(hist, "Pas encore d'historique", Font.systemFont(10), C.grey);
  hist.addSpacer();
  const ch = card(mid, chartW, mh);
  ch.setPadding(6, 6, 4, 6);
  label(ch, " KM / SEMAINE");
  ch.addSpacer(1);
  weekChart(core, ch, m.weeks, chartW - 12, mh - 22);
  w.addSpacer(gap);

  // Prochaine séance
  const n = m.next;
  const nx = card(w, W, compact ? 44 : 48, core.scriptUrl(core.SCRIPTS.entry, { action: "add" }));
  nx.setPadding(6, 10, 6, 10);
  nx.borderColor = C.lime;
  nx.borderWidth = 1;
  const nh = row(nx);
  label(nh, "PROCHAINE SÉANCE", C.lime);
  nh.addSpacer();
  if (n) label(nh, `${core.shortDate(n.date)} · ${when(core, n)}`, C.white);
  nx.addSpacer();
  const nr = row(nx, 4);
  if (n) {
    txt(nr, n.title, big(16));
    nr.addSpacer();
    txt(nr, `${core.fmtKm(n.km)} km`, big(14));
    nr.addSpacer();
    txt(nr, `${core.fmtRange(n.paceLo, n.paceHi)}/km`, big(14), C.lime);
  } else txt(nr, "Ajoute une séance au planning", Font.systemFont(11), C.grey);
  w.addSpacer();

  // Conseils
  for (const a of m.advice.slice(0, 2)) {
    const x = row(w, 5);
    const bar = x.addStack();
    bar.size = new Size(3, 11);
    bar.cornerRadius = 1.5;
    bar.backgroundColor = a.level === "warn" ? C.amber : C.lime;
    const t = txt(x, `${a.title} : ${a.text}`, Font.mediumSystemFont(10), C.white, 0.75);
    t.lineLimit = 1;
    x.addSpacer();
    w.addSpacer(2);
  }
  w.addSpacer();
  weeklyBlock(core, w, m, W);
  return w;
}

function messageWidget(title, detail) {
  const w = base();
  txt(w, "RUNNING COACH", Font.heavySystemFont(11), C.lime);
  w.addSpacer(6);
  const t = txt(w, title, Font.semiboldSystemFont(13));
  t.lineLimit = 2;
  const d = txt(w, detail, Font.systemFont(10), C.grey);
  d.lineLimit = 4;
  w.addSpacer();
  return w;
}

function buildWidget(core, family, now = new Date()) {
  let data;
  try {
    data = core.store().load(now);
  } catch (e) { // stockage inaccessible : profil par défaut, sans inventer de séance
    data = { profile: core.normalizeProfile(null), runs: [], warnings: ["Données inaccessibles."], initialized: true };
  }
  const m = core.buildModel(data.profile, data.runs, now);
  if (data.warnings.length) m.advice.unshift({ level: "warn", title: "Données", text: data.warnings[0] });
  const size = widgetSizes();
  const w = family === "small" ? smallWidget(core, m)
    : family === "medium" ? mediumWidget(core, m, size)
      : family === "large" ? largeWidget(core, m, size)
        : messageWidget("Format non pris en charge", "Choisis un widget petit, moyen ou grand.");
  w.refreshAfterDate = core.nextRefresh(now);
  return w;
}

async function present(w, family) {
  if (family === "small") await w.presentSmall();
  else if (family === "medium") await w.presentMedium();
  else await w.presentLarge();
}

async function main() {
  let core;
  try {
    core = importModule("RunningCoach-Core");
  } catch (e) {
    const w = messageWidget("Module RunningCoach-Core manquant", "Ajoute RunningCoach-Core dans Scriptable, ouvre-le une fois, puis relance.");
    if (config.runsInWidget) Script.setWidget(w);
    else await w.presentMedium();
    return;
  }
  if (config.runsInWidget) {
    let w;
    try {
      w = buildWidget(core, config.widgetFamily);
    } catch (e) {
      console.error(e);
      w = messageWidget("Affichage impossible", String((e && e.message) || e));
    }
    Script.setWidget(w);
    return;
  }
  const view = args.queryParameters && args.queryParameters.view;
  if (["small", "medium", "large"].includes(view)) return present(buildWidget(core, view), view);
  const a = new Alert();
  a.title = "Running Coach";
  a.message = "Aperçu du widget ou accès rapide.";
  ["Aperçu petit", "Aperçu moyen", "Aperçu grand", "Séances", "Réglages"].forEach((x) => a.addAction(x));
  a.addCancelAction("Fermer");
  const i = await a.presentSheet();
  if (i >= 0 && i < 3) {
    const f = ["small", "medium", "large"][i];
    await present(buildWidget(core, f), f);
  } else if (i === 3) Safari.open(core.scriptUrl(core.SCRIPTS.entry));
  else if (i === 4) Safari.open(core.scriptUrl(core.SCRIPTS.settings));
}

await main();
Script.complete();
