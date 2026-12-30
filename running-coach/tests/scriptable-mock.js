// Faux environnement Scriptable, volontairement strict : lire ou écrire un membre absent de la
// liste blanche lève une erreur. Cette liste n'a pas pu être comparée page à page à la documentation
// officielle (https://scriptable.app/docs/). Il attrape les fautes d'API ; il ne remplace pas un essai sur iPhone.
const fs = require("fs"), path = require("path"), vm = require("vm");
const ROOT = path.join(__dirname, "..");

function strict(name, target, allowed) {
  const ok = new Set([...allowed, ...Object.getOwnPropertyNames(target)]);
  const pass = (k) => typeof k === "symbol" || k === "then" || k === "toJSON" || k === "constructor" || String(k).startsWith("_");
  return new Proxy(target, {
    get(t, k) { if (k === "_raw") return t; if (!pass(k) && !ok.has(k)) throw new Error(`API inconnue : ${name}.${String(k)}`); return t[k]; },
    set(t, k, v) { if (!pass(k) && !ok.has(k)) throw new Error(`API inconnue : ${name}.${String(k)} =`); t[k] = v; return true; },
  });
}

function createEnv({ script = "RunningCoach", inWidget = false, family = null, query = {}, screen = { width: 393, height: 852 }, disk = {}, keychain = {}, answers = [], http = null, missingCore = false, now = null } = {}) {
  const log = { widget: null, presented: [], alerts: [], opened: [], tables: [], exported: [], requests: [], errors: [] };
  const next = (kind) => {
    if (!answers.length) throw new Error(`Réponse manquante pour ${kind} : ${JSON.stringify(log.alerts.slice(-1))}`);
    return answers.shift();
  };
  const font = (weight, rounded) => (size) => ({ size, weight, rounded });
  const Font = strict("Font", {
    systemFont: font(400), mediumSystemFont: font(500), semiboldSystemFont: font(600), boldSystemFont: font(700),
    heavySystemFont: font(800), boldRoundedSystemFont: font(700, true),
  }, []);
  class Color { constructor(hex) { if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new Error("Couleur " + hex); this.hex = hex; } }
  class Size { constructor(w, h) { if (!(w > 0 && h > 0)) throw new Error(`Taille ${w}×${h}`); this.width = w; this.height = h; } }
  class Rect { constructor(x, y, width, height) { if (![x, y, width, height].every(Number.isFinite)) throw new Error("Rect"); Object.assign(this, { x, y, width, height }); } }
  function LinearGradient() { return strict("LinearGradient", {}, ["colors", "locations", "startPoint", "endPoint"]); }
  function Path() { return strict("Path", { addRoundedRect(r, a, b) { if (a > r.width / 2 + 1e-6 || b > r.height / 2 + 1e-6) throw new Error("Rayon trop grand"); this._r = { ...r, rx: a }; } }, []); }
  function DrawContext() {
    const ops = []; let fill, f, col, cur;
    return strict("DrawContext", {
      addPath(p) { cur = p._r; }, setFillColor(c) { fill = c.hex; }, fillPath() { ops.push({ rect: cur, fill }); },
      setFont(x) { f = x; }, setTextColor(c) { col = c.hex; }, setTextAlignedCenter() {},
      drawTextInRect(text, rect) { if (typeof text !== "string") throw new Error("drawTextInRect attend une chaîne"); ops.push({ text, rect, font: f, color: col }); },
      getImage() { return { _ops: ops, size: this.size }; },
    }, ["size", "opaque", "respectScreenScale"]);
  }
  const TEXT = ["text", "font", "textColor", "lineLimit", "minimumScaleFactor", "url", "textOpacity"];
  const container = (name, extra, props) => {
    const kids = [];
    const o = {
      _kids: kids, _type: name,
      addText(t) { if (typeof t !== "string") throw new Error("addText attend une chaîne"); const x = strict("WidgetText", { _type: "text", text: t, centerAlignText() {}, rightAlignText() {}, leftAlignText() {} }, TEXT); kids.push(x); return x; },
      addImage(i) { const x = strict("WidgetImage", { _type: "image", image: i }, ["imageSize", "cornerRadius", "tintColor", "url"]); kids.push(x); return x; },
      addStack() { const x = Stack(); kids.push(x); return x; },
      addSpacer(n) { kids.push({ _type: "spacer", n }); },
      setPadding(...p) { if (p.length !== 4) throw new Error("setPadding attend 4 valeurs"); this._pad = p; },
      ...extra,
    };
    return strict(name, o, props);
  };
  const Stack = () => container("WidgetStack", {
    layoutHorizontally() { this._dir = "row"; }, layoutVertically() { this._dir = "column"; },
    centerAlignContent() { this._align = "center"; }, topAlignContent() {}, bottomAlignContent() {},
  }, ["backgroundColor", "backgroundGradient", "spacing", "size", "cornerRadius", "borderWidth", "borderColor", "url"]);
  function ListWidget() {
    const show = (f) => async function () { log.presented.push({ family: f, widget: this }); };
    return container("ListWidget", { presentSmall: show("small"), presentMedium: show("medium"), presentLarge: show("large") },
      ["backgroundColor", "backgroundGradient", "spacing", "url", "refreshAfterDate"]);
  }
  const field = () => strict("TextField", {
    setNumberPadKeyboard() {}, setDecimalPadKeyboard() {}, setNumbersAndPunctuationKeyboard() {}, setDefaultKeyboard() {},
  }, ["text", "placeholder", "isSecure", "font", "textColor"]);
  function Alert() {
    const actions = [], fields = [];
    let vals = [];
    // Réponse : libellé (début) de l'action, -1 pour annuler, ou { fields: [...], tap: "libellé" }.
    const run = async function () {
      log.alerts.push({ title: this.title, message: this.message, actions: [...actions], fields: fields.map((x) => ({ ...x })) });
      if (actions.length === 1 && actions[0] === "OK") return 0;
      const a = next(this.title);
      const tap = a && a.tap !== undefined ? a.tap : a;
      vals = fields.map((x, i) => (a && a.fields && a.fields[i] !== undefined ? a.fields[i] : x.text));
      if (tap === -1) return -1;
      const i = actions.findIndex((x) => x.startsWith(tap));
      if (i < 0) throw new Error(`Action « ${tap} » absente de ${this.title} : ${actions}`);
      return i;
    };
    return strict("Alert", {
      addAction(t) { actions.push(t); }, addDestructiveAction(t) { actions.push(t); }, addCancelAction() {},
      addTextField(p, t) { if (typeof t !== "string") throw new Error("addTextField attend une chaîne"); fields.push({ placeholder: p, text: t }); return field(); },
      addSecureTextField(p, t) { fields.push({ placeholder: p, text: t }); return field(); },
      textFieldValue(i) { if (i >= vals.length) throw new Error("Champ inexistant " + i); return vals[i]; },
      presentAlert: run, presentSheet: run,
    }, ["title", "message"]);
  }
  function UITable() {
    const rows = [];
    return strict("UITable", {
      addRow(r) { rows.push(r); },
      async present() { log.tables.push(rows); const a = next("UITable"); if (a !== -1) rows[a].onSelect(a); },
    }, ["showSeparators"]);
  }
  function UITableRow() {
    const cells = [];
    return strict("UITableRow", {
      _cells: cells,
      addText(a, b) { const c = strict("UITableCell", { _t: [a, b], rightAligned() {}, leftAligned() {}, centerAligned() {} }, ["widthWeight", "titleFont", "titleColor", "subtitleColor", "subtitleFont"]); cells.push(c); return c; },
    }, ["isHeader", "height", "dismissOnSelect", "onSelect", "backgroundColor", "cellSpacing"]);
  }
  function DatePicker() { return strict("DatePicker", { async pickDate() { const a = next("DatePicker"); if (a === -1) throw new Error("cancelled"); return a; } }, ["initialDate", "minimumDate", "maximumDate"]); }
  const fm = strict("FileManager", {
    documentsDirectory: () => "/docs", joinPath: (a, b) => `${a}/${b}`,
    fileExists: (p) => p in disk, createDirectory(p, i) { if (i !== true) throw new Error("createDirectory"); disk[p] = null; },
    readString(p) { if (!(p in disk)) throw new Error("Fichier absent " + p); return disk[p]; },
    writeString(p, s) { if (!(p.slice(0, p.lastIndexOf("/")) in disk)) throw new Error("Dossier absent"); disk[p] = s; },
  }, []);
  function Request(url) {
    return strict("Request", {
      url,
      async loadString() {
        log.requests.push({ url, method: this.method, headers: this.headers });
        if (!http) throw new Error("Pas de réseau");
        const r = http(url, this);
        this.response = { statusCode: r.status };
        return r.body;
      },
    }, ["method", "headers", "body", "timeoutInterval", "response"]);
  }
  class FakeDate extends Date { constructor(...a) { if (!a.length && now) super(now.getTime()); else super(...a); } static now() { return now ? now.getTime() : Date.now(); } }
  const globals = {
    Font, Color, Size, Rect, LinearGradient, Path, DrawContext, ListWidget, Alert, UITable, UITableRow, DatePicker, Request, Date: FakeDate,
    FileManager: strict("FileManager", { local: () => fm, iCloud: () => fm }, []),
    Device: strict("Device", { screenSize: () => screen }, []),
    config: strict("config", { runsInWidget: inWidget, runsInApp: !inWidget, widgetFamily: family }, []),
    args: strict("args", { queryParameters: query, widgetParameter: null }, []),
    Script: strict("Script", { setWidget(w) { log.widget = w; }, complete() { log.completed = true; }, name: () => script }, []),
    Safari: strict("Safari", { open(u) { log.opened.push(u); } }, []),
    Keychain: strict("Keychain", { contains: (k) => k in keychain, get(k) { if (!(k in keychain)) throw new Error("Clé absente"); return keychain[k]; }, set(k, v) { keychain[k] = v; }, remove(k) { delete keychain[k]; } }, []),
    DocumentPicker: strict("DocumentPicker", {
      async openFile() { const a = next("DocumentPicker"); if (a === -1) throw new Error("cancelled"); disk["/picked"] = a; return "/picked"; },
      async exportString(s, n) { log.exported.push({ s, n }); return ["/x"]; },
    }, []),
    console: { log() {}, warn() {}, error(e) { log.errors.push(e); } },
  };
  // Ni require, ni process, ni module Node : ces scripts ne doivent dépendre que de Scriptable.
  const wrap = (file, params, pre) => vm.runInThisContext(`(async function(${params}){"use strict";\n${fs.readFileSync(path.join(ROOT, file), "utf8")}\n})`, { filename: file });
  const names = Object.keys(globals), hidden = ["require", "process", "Buffer", "window", "document", "fetch", "setTimeout"];
  globals.importModule = (n) => {
    if (missingCore) throw new Error("module introuvable");
    const module = { exports: {} };
    // Exécution synchrone : le module ne contient pas d'await au premier niveau.
    vm.runInThisContext(`(function(${[...names, ...hidden, "module"]}){\n${fs.readFileSync(path.join(ROOT, n + ".js"), "utf8")}\n})`, { filename: n + ".js" })(...names.map((k) => globals[k]), ...hidden.map(() => undefined), module);
    return module.exports;
  };
  const all = [...names, "importModule"];
  return { log, disk, keychain, answers, core: () => globals.importModule("RunningCoach-Core"),
    run: () => wrap(`${script}.js`, [...all, ...hidden])(...all.map((k) => globals[k]), ...hidden.map(() => undefined)) };
}
module.exports = { createEnv };
