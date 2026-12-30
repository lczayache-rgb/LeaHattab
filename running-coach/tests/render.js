// Rendu SIMULÉ des widgets (Chromium) : node tests/render.js [dossier de sortie]
// Les arbres viennent du vrai script ; polices et espacements iOS réels peuvent différer légèrement.
const path = require("path"), { chromium } = require("playwright");
const { createEnv } = require("./scriptable-mock.js"), core = require("../RunningCoach-Core.js");
const out = process.argv[2] || path.join(__dirname, "../docs");
const NOW = new Date(2026, 11, 30, 10), P = core.normalizeProfile(null);
const SCREENS = { "iphone-15": [393, 852, 158, 338, 354], "iphone-13-mini": [375, 812, 155, 329, 345], "iphone-se": [375, 667, 148, 321, 324] };
const relabel = (s) => core.sampleRuns(NOW).map((r, i) => ({ ...r, source: s, rpe: i ? r.rpe : 9 }));
const DATA = { exemple: core.sampleRuns(NOW), vide: [], garmin: relabel("garmin-csv"), manuel: relabel("manual") };

const css = (o) => Object.entries(o).filter(([, v]) => v != null).map(([k, v]) => `${k}:${v}`).join(";");
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const bg = (n) => (n.backgroundGradient ? `linear-gradient(${n.backgroundGradient.colors.map((c) => c.hex)})` : n.backgroundColor && n.backgroundColor.hex);
const px = (n) => `${n}px`;
function svg(img, s) {
  const b = img._ops.map((o) => o.rect && o.fill
    ? `<rect x="${o.rect.x}" y="${o.rect.y}" width="${o.rect.width}" height="${o.rect.height}" rx="${o.rect.rx}" fill="${o.fill}"/>`
    : `<text x="${o.rect.x + o.rect.width / 2}" y="${o.rect.y + o.font.size}" text-anchor="middle" font-size="${o.font.size}" font-weight="${o.font.weight}" fill="${o.color}">${esc(o.text)}</text>`).join("");
  return `<svg width="${s.width}" height="${s.height}" viewBox="0 0 ${img.size.width} ${img.size.height}" style="flex:none;display:block">${b}</svg>`;
}
function html(node, dir) {
  const n = node._raw || node;
  if (n._type === "spacer") return `<i style="${n.n == null ? "flex:1 1 0" : `flex:none;${dir === "row" ? "width" : "height"}:${n.n}px`}"></i>`;
  if (n._type === "image") return svg(n.image, n.imageSize);
  if (n._type === "text") return `<span class=t data-min="${n.minimumScaleFactor || 1}" data-lines="${n.lineLimit || 0}" style="${css({ "font-size": px(n.font.size), "font-weight": n.font.weight, color: n.textColor.hex, "white-space": n.lineLimit === 1 ? "nowrap" : "normal" })}">${esc(n.text)}</span>`;
  const d = n._dir || (n._type === "ListWidget" ? "column" : "row");
  const flex = n._kids.some((k) => k._type === "spacer" && k.n == null);
  return `<div class=s style="${css({
    "flex-direction": d, gap: n.spacing && px(n.spacing), "align-items": n._align || "flex-start", background: bg(n),
    padding: n._pad && n._pad.map(px).join(" "), "border-radius": n.cornerRadius && px(n.cornerRadius),
    "box-shadow": n.borderWidth && `inset 0 0 0 ${n.borderWidth}px ${n.borderColor.hex}`,
    width: n.size && px(n.size.width), height: n.size && px(n.size.height), flex: n.size && "none",
    "align-self": !n.size && flex && d === "row" ? "stretch" : null,
  })}">${n._kids.map((k) => html(k, d)).join("")}</div>`;
}
async function tree(family, runs, [w, h]) {
  const e = createEnv({ inWidget: true, family, now: NOW, screen: { width: w, height: h }, disk: { "/docs/RunningCoach": null, "/docs/RunningCoach/profile.json": JSON.stringify(P), "/docs/RunningCoach/workouts.json": JSON.stringify({ runs }) } });
  await e.run();
  if (e.log.errors.length) throw e.log.errors[0];
  return html(e.log.widget, "column");
}
(async () => {
  const b = await chromium.launch();
  const page = await b.newPage({ viewport: { width: 1200, height: 800 }, deviceScaleFactor: 2 });
  let problems = 0;
  for (const [sn, scr] of Object.entries(SCREENS)) for (const [dn, runs] of Object.entries(DATA)) {
    const box = async (f, w, h) => `<div class=w id=${f} style="width:${w}px;height:${h}px">${await tree(f, runs, scr)}</div>`;
    const [, , s, m, l] = scr;
    await page.setContent(`<meta charset=utf8><style>body{margin:0;background:#5b6b78;font-family:"SF Pro Text",Inter,"Liberation Sans",Arial,sans-serif;line-height:1.2}
      #all{display:inline-flex;gap:20px;padding:20px;align-items:flex-start}.c{display:flex;flex-direction:column;gap:20px}
      .w{border-radius:22px;overflow:hidden;display:flex}.w>.s{flex:1;min-width:0}.s{display:flex;box-sizing:border-box;min-width:0}.t{flex:0 1 auto;min-width:0;max-width:100%}</style>
      <div id=all><div class=c>${await box("small", s, s)}${await box("medium", m, s)}</div>${await box("large", m, l)}</div>`);
    const bad = await page.evaluate(() => {
      const r = [];
      // Reproduit minimumScaleFactor : réduit les textes trop larges jusqu'à leur minimum.
      document.querySelectorAll(".t").forEach((t) => {
        if (t.dataset.lines !== "1") return;
        const base = parseFloat(t.style.fontSize); let k = 1;
        while (t.scrollWidth > t.clientWidth + 1 && k > +t.dataset.min) { k -= 0.02; t.style.fontSize = base * k + "px"; }
        if (t.scrollWidth > t.clientWidth + 1) r.push("tronqué : " + t.textContent);
        else if (k < 0.85) r.push(`réduit à ${k.toFixed(2)} : ${t.textContent}`);
      });
      document.querySelectorAll(".s").forEach((s) => { if (s.scrollHeight > s.clientHeight + 1 || s.scrollWidth > s.clientWidth + 1) r.push(`déborde (${s.scrollWidth}×${s.scrollHeight} dans ${s.clientWidth}×${s.clientHeight}) : ${s.textContent.slice(0, 50)}`); });
      return r;
    });
    bad.forEach((x) => { problems++; console.log(`${sn}/${dn} ${x}`); });
    if (sn === "iphone-15" && dn !== "manuel" || process.env.ALL) await (await page.$("#all")).screenshot({ path: path.join(out, `apercu-${process.env.ALL ? sn + "-" : ""}${dn}.png`) });
  }
  await b.close();
  console.log(problems ? `${problems} problème(s)` : "Aucun débordement ni texte tronqué");
  process.exitCode = problems ? 1 : 0;
})();
