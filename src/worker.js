// 51 Okey — Cloudflare Worker + Durable Object (her oda bir Durable Object)
// Taşları sunucu karıştırır ve dağıtır, hamleleri sunucu doğrular.
// Her oyuncuya yalnızca kendi eli gönderilir.
import { DurableObject } from "cloudflare:workers";

const CODE_RE = /[^A-Z0-9]/g;

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === "/ws") {
      const code = (url.searchParams.get("room") || "").toUpperCase().replace(CODE_RE, "").slice(0, 6);
      if (!code) return new Response("Oda kodu yok", { status: 400 });
      if (req.headers.get("Upgrade") !== "websocket") return new Response("WebSocket gerekli", { status: 426 });
      const stub = env.ROOMS.get(env.ROOMS.idFromName(code));
      return stub.fetch(req);
    }
    return env.ASSETS.fetch(req);
  },
};

/* ------------------------------------------------------------------ */
/* Oyun kuralları (tamamen senkron; G o an işlenen odanın durumu)       */
/* ------------------------------------------------------------------ */
let G = null;
const K = (t) => t % 53;
const E = (t) => { const k = K(t); return k == 52 && G.ok >= 0 ? G.ok : k; };
const J = (t) => (G.ok >= 0 ? K(t) == G.ok : K(t) == 52);
const C = (t) => (J(t) ? 4 : (E(t) / 13) | 0);
const N = (t) => (J(t) ? 0 : (E(t) % 13) + 1);
const CAT = [1000, 800, 600, 1000];
const DEF = { tl: 30, isl: 1, per10: 1, sol10: 1, lim2: 1, okal: 1 };
const CF = () => Object.assign({}, DEF, G.cfg || {});
const fm = (v) => { const m = Math.floor(v + 1e-9), y = Math.round((v - m) * 3); return m + (y ? " yan " + y : ""); };
const nS = () => fm(Math.floor(G.tS * 3 + 1e-9) / 3 + 1 / 3);
const nP = () => Math.floor(G.tP) + 1;
const fail = (m) => { throw new Error(m); };

function mk(a) {
  let b = null;
  for (let w = 0; w + 3 <= a.length; w++) {
    const m = a[w + 1], l = a.reduce((s, x) => s + x, 0) - a[w] - m - a[w + 2], v = m + l / 3;
    if (!b || v > b.v) b = { m, l, v };
  }
  return b;
}
function ev(ts) {
  const n = ts.length; if (n < 3) return null;
  const rs = ts.filter((x) => !J(x)); if (!rs.length) return null;
  const nn = new Set(rs.map(N)), cc = new Set(rs.map(C));
  if (nn.size == 1 && cc.size == rs.length && n <= 4) return mk(Array(n).fill([...nn][0]));
  if (cc.size == 1 && nn.size == rs.length) {
    const v = rs.map(N), mn = Math.min(...v), mx = Math.max(...v); let b = null;
    for (let s = Math.max(1, mx - n + 1); s <= Math.min(mn, 14 - n); s++) {
      const r = mk(Array.from({ length: n }, (_, i) => s + i)); if (!b || r.v > b.v) b = r;
    }
    return b;
  }
  return null;
}
function pv(a) {
  const [x, y] = a; if (x == null || y == null) return 0;
  if (J(x) && J(y)) return 0; if (J(x)) return N(y); if (J(y)) return N(x);
  return N(x) == N(y) && C(x) == C(y) ? N(x) : 0;
}
function rnd(n) { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] % n; }
function deal() {
  const g = G, a = [...Array(106).keys()];
  for (let i = 105; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  const n = g.p.length, s = (g.n - 1) % n;
  g.h = g.p.map((_, i) => a.splice(0, i == s ? 15 : 14));
  g.ind = a.pop();
  { const k = K(g.ind); g.ok = k == 52 ? -1 : ((k / 13) | 0) * 13 + ((k % 13) + 1) % 13; }
  g.pile = a; g.ds = g.p.map(() => []); g.tb = []; g.o = g.p.map(() => 0); g.os = g.p.map(() => "");
  g.pen = g.p.map(() => 0); g.sahte = g.ok < 0 ? 1 : 0;
  // Renk değeri göstergeden belirlenir ve 11 el boyunca kalır: gösterge olarak ilk gelen renk 1000,
  // ikinci gelen 800, üçüncü 600, hiç gelmemiş/son renk 1000. O elin değeri göstergenin rengine göre.
  g.cats = g.cats || {};
  if (!g.sahte && g.cats[C(g.ind)] === undefined) g.cats[C(g.ind)] = CAT[Object.keys(g.cats).length];
  g.tS = 16.99; g.tP = 25.5; g.t = s; g.d = 1; g.dd = null; g.ly = 0; g.wk = {}; g.lk = null; g.ph = "play";
}
function next() { if (G.n >= 11) G.ph = "end"; else { G.n++; deal(); } }
function fin(w, t) {
  const g = G, cat = g.sahte ? 2000 : g.n == 11 ? 1000 : g.cats[C(g.ind)] || 1000;
  const x = (g.o.some((o, k) => k != w && o) ? 1 : 2) * (g.o[w] == "p" ? 2 : 1) * (J(t) ? 2 : 1);
  const rows = g.p.map((p, k) => {
    const ex = g.pen[k]; let base = 0, left = 0;
    if (k != w) { left = g.h[k].reduce((s, y) => s + (J(y) ? 25 : N(y)), 0); base = (g.o[k] ? (left * cat) / 100 : cat) * x; }
    else base = -cat / 4;
    return { n: p.name, o: g.o[k] ? 1 : 0, left, base, ex, tot: ex + base };
  });
  rows.forEach((r, k) => (g.pen[k] = r.tot));
  g.sm = { n: g.n, w: g.p[w].name, cat, x, rows };
  (g.hist = g.hist || []).push({ n: g.n, w, rows: rows.map((r) => r.tot) });
  g.p.forEach((_, k) => (g.tot[k] += g.pen[k]));
  g.last = `El ${g.n}: ${g.p[w].name} bitirdi (${cat}${x > 1 ? " ×" + x : ""})`;
  next();
}
function endDraw() {
  const g = G;
  (g.hist = g.hist || []).push({ n: g.n, w: -1, rows: g.pen.slice() });
  g.p.forEach((_, k) => (g.tot[k] += g.pen[k]));
  g.last = "Taşlar bitti, el berabere."; next();
}
const okPer = (p, t) => (p.t == "s" ? ev(p.a.concat(t)) : p.a.length < 4 && pv([p.a.find((x) => !J(x)), t]));
function discard(i, t) {
  const g = G, h = g.h[i];
  h.splice(h.indexOf(t), 1); g.lk = null;
  // İşlek taş: 500 ceza yazılır, taş yerde kalır ve sonraki oyuncu onu alamaz, desteden çeker.
  if (CF().isl && g.tb.some((p) => okPer(p, t))) { g.pen[i] += 500; g.lk = t; g.last = g.p[i].name + " işlek taş attı: 500 ceza. Taş yerde kalır, alınamaz."; }
  g.ds[i].push(t); g.d = 0; g.dd = null; g.wk = {};
  if (!h.length) fin(i, t); else g.t = (i + 1) % g.p.length;
}
function doOpen(i, stg) {
  const g = G, h = g.h[i], pers = stg.filter((x) => x.length > 2), prs = stg.filter((x) => x.length == 2), tiles = stg.flat(), op = g.o[i];
  if (!stg.length) fail("Istakada per bulunamadı. Perleri yan yana diz, aralarında boş yuva bırak.");
  if (pers.length && prs.length) fail("Düz ve çift karışık açılamaz.");
  if (stg.some((x) => x.length < 2)) fail("Tek taş per olmaz.");
  if (h.length - tiles.length < 1) fail("Atmak için elinde en az 1 taş kalmalı.");
  const ty = pers.length ? "s" : "p";
  if (op && op != ty) fail("Açılış türünle aynı türde per koy.");
  if (ty == "s") {
    const es = pers.map(ev);
    if (es.some((e) => !e)) fail("Geçersiz per: " + pers[es.findIndex((e) => !e)].map((t) => (J(t) ? "okey" : N(t))).join("-") + ".");
    const v = es.reduce((s, e) => s + e.v, 0);
    if (!op) {
      if (v < g.tS + 1e-6) fail(`Düz açılış en az ${nS()}, seninki ${fm(v)}.`);
      g.tS = v; g.tP = Math.max(g.tP, 1.5 * v); g.os[i] = fm(v) + " düz";
    }
  } else {
    if (prs.some((x) => !pv(x))) fail("Geçersiz çift var.");
    const S = [...new Set(prs.map(pv))].reduce((s, x) => s + x, 0);
    if (!op) {
      if (S <= g.tP) fail(`Çift açılış en az ${nP()}, seninki ${S}.`);
      g.tP = S; g.tS = Math.max(g.tS, (S * 2) / 3); g.os[i] = S + " çift";
    }
  }
  if (!op && g.dd != null && CF().sol10) {
    const q = (i + g.p.length - 1) % g.p.length, c = (J(g.dd) ? 25 : N(g.dd)) * 10;
    g.pen[q] += c; g.last = g.p[q].name + " için " + c + " ceza yazıldı (açmadan alınan taş).";
  }
  stg.forEach((a) => g.tb.push({ o: i, t: ty, a }));
  g.h[i] = h.filter((t) => !tiles.includes(t)); g.o[i] = ty; g.ly = 1;
}
function wsl(p) {
  const ws = p.a.filter(J), rs = p.a.filter((t) => !J(t));
  if (!ws.length || !rs.length) return [];
  if (p.t == "p") return ws.map((w) => ({ w, n: N(rs[0]), cs: [C(rs[0])] }));
  const nn = new Set(rs.map(N)), cc = new Set(rs.map(C));
  if (nn.size == 1 && cc.size == rs.length && p.a.length <= 4) return ws.map((w) => ({ w, n: [...nn][0], cs: [0, 1, 2, 3].filter((c) => !cc.has(c)) }));
  if (cc.size == 1 && nn.size == rs.length) {
    const v = rs.map(N), n = p.a.length, mn = Math.min(...v), mx = Math.max(...v); let bs = 0, bv = -1;
    for (let s = Math.max(1, mx - n + 1); s <= Math.min(mn, 14 - n); s++) { const r = mk(Array.from({ length: n }, (_, i) => s + i)); if (r.v > bv) { bv = r.v; bs = s; } }
    const ms = Array.from({ length: n }, (_, i) => bs + i).filter((x) => !v.includes(x));
    return ws.map((w, k) => ({ w, n: ms[k], cs: [C(rs[0])] }));
  }
  return [];
}
function work(i, k, t) {
  const g = G, p = g.tb[k];
  if (!p) fail("Per bulunamadı.");
  if (!g.o[i]) fail("Taş işlemek için önce açmalısın.");
  if (g.h[i].length < 2) fail("Atmak için en az 1 taş kalmalı.");
  if (!okPer(p, t)) fail("Bu taş buraya işlenmez.");
  const wc = (g.wk || {})[k] || 0;
  if (CF().lim2 && wc >= 2) fail("Bir pere bir turda en fazla 2 taş işlenebilir, fazlası sonraki tura kalsın.");
  (g.wk = g.wk || {})[k] = wc + 1;
  if (p.o != i && CF().per10) { const c = (J(t) ? 25 : N(t)) * 10; g.pen[p.o] += c; g.last = g.p[p.o].name + " için " + c + " ceza yazıldı (perine taş işlendi)."; }
  p.a.push(t); g.h[i].splice(g.h[i].indexOf(t), 1); g.ly = 1;
}
function swapW(i, k, t) {
  const g = G, p = g.tb[k];
  if (!CF().okal) fail("Bu odada perden okey alma kapalı.");
  if (!p) fail("Per bulunamadı.");
  if (!g.o[i]) fail("Okey almak için önce açmalısın.");
  const sl = wsl(p).find((s) => !J(t) && N(t) == s.n && s.cs.includes(C(t)));
  if (!sl) fail("Bu taş perdeki okeyin yerine geçmiyor.");
  p.a[p.a.indexOf(sl.w)] = t; const h = g.h[i]; h.splice(h.indexOf(t), 1); h.push(sl.w);
  const c = sl.n * 10; if (p.o != i) g.pen[p.o] += c;
  g.last = g.p[i].name + " okeyi aldı" + (p.o != i ? ", " + g.p[p.o].name + " için " + c + " ceza yazıldı." : " (kendi perinden, ceza yok).");
  g.ly = 1;
}
function melds(h) {
  const m = [], u = new Set();
  for (let c = 0; c < 4; c++) {
    const ts = h.filter((t) => C(t) == c && !J(t)).sort((a, b) => N(a) - N(b)); let r = [];
    ts.forEach((t) => {
      if (r.length && N(t) == N(r.at(-1))) return;
      if (r.length && N(t) != N(r.at(-1)) + 1) { if (r.length > 2) m.push(r); r = []; }
      r.push(t);
    });
    if (r.length > 2) m.push(r);
  }
  m.flat().forEach((t) => u.add(t));
  for (let n = 1; n <= 13; n++) {
    const s = new Set(), q = [];
    h.forEach((t) => { if (!J(t) && N(t) == n && !u.has(t) && !s.has(C(t))) { s.add(C(t)); q.push(t); } });
    if (q.length > 2) m.push(q);
  }
  return m;
}
function worst(i) {
  const hh = G.h[i];
  const sc = (t) => (J(t) ? 99 : hh.filter((x) => x != t && !J(x) && ((N(x) == N(t) && C(x) != C(t)) || (C(x) == C(t) && Math.abs(N(x) - N(t)) < 3))).length * 10 - N(t));
  return hh.reduce((b, t) => (sc(t) < sc(b) ? t : b), hh[0]);
}
function botMove(i) {
  const g = G;
  if (!g.d) { if (!g.pile.length) return endDraw(); g.h[i].push(g.pile.pop()); g.d = 1; }
  if (g.dd != null && g.h[i].includes(g.dd) && !g.ly) { // botun eline soldan gelmiş taş varsa geri bırak
    const q = (i + g.p.length - 1) % g.p.length; g.h[i].splice(g.h[i].indexOf(g.dd), 1); g.ds[q].push(g.dd); g.dd = null;
    if (!g.pile.length) return endDraw(); g.h[i].push(g.pile.pop());
  }
  const ms = melds(g.h[i].filter((t) => !J(t)));
  g.h[i].filter(J).forEach((w) => {
    let b = -1, bv = 0;
    ms.forEach((x, k) => { const e = ev(x.concat(w)), f = ev(x); if (e && f && e.v - f.v > bv) { bv = e.v - f.v; b = k; } });
    if (b >= 0) ms[b] = ms[b].concat(w);
  });
  const es = ms.map(ev);
  if (ms.length && es.every(Boolean) && g.h[i].length - ms.flat().length >= 1) {
    const v = es.reduce((s, e) => s + e.v, 0);
    if (g.o[i] == "s" || (!g.o[i] && v > g.tS + 1e-6)) { try { doOpen(i, ms); } catch (e) {} }
  }
  if (g.o[i] == "s")
    for (const t of [...g.h[i]]) {
      if (g.h[i].length < 2) break;
      const kk = g.tb.findIndex((p, x) => p.t == "s" && ev(p.a.concat(t)) && (!CF().lim2 || ((g.wk || {})[x] || 0) < 2));
      if (kk >= 0) { try { work(i, kk, t); } catch (e) {} }
    }
  discard(i, worst(i));
}
function autoMove(i) {
  const g = G, p = g.p[i], h = g.h[i];
  p.to = (p.to || 0) + 1; if (p.to >= 2) p.away = 1;
  if (g.d && g.dd != null && !g.ly && h.includes(g.dd)) {
    const q = (i + g.p.length - 1) % g.p.length; h.splice(h.indexOf(g.dd), 1); g.ds[q].push(g.dd); g.d = 0; g.dd = null;
  }
  if (!g.d) { if (!g.pile.length) return endDraw(); h.push(g.pile.pop()); g.d = 1; }
  g.last = p.name + " için süre doldu, otomatik taş atıldı." + (p.away ? " Dönene kadar bot oynuyor." : "");
  discard(i, worst(i));
}

/* ------------------------------------------------------------------ */
/* Oda (Durable Object)                                                */
/* ------------------------------------------------------------------ */
const isTile = (t) => Number.isInteger(t) && t >= 0 && t < 106;
const cleanName = (s) => String(s || "Oyuncu").replace(/[<>&"'`]/g, "").trim().slice(0, 14) || "Oyuncu";
const cleanMsg = (s) => String(s || "").replace(/[<>&"'`]/g, "").trim().slice(0, 40);

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.g = null; this.pids = []; this.chat = [];
    ctx.blockConcurrencyWhile(async () => {
      this.g = (await ctx.storage.get("g")) || null;
      this.pids = (await ctx.storage.get("pids")) || [];
      this.chat = (await ctx.storage.get("chat")) || [];
    });
  }

  async fetch(req) {
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ pid: "" });
    return new Response(null, { status: 101, webSocket: client });
  }

  online(pid) { return this.ctx.getWebSockets().some((o) => o.readyState === 1 && (o.deserializeAttachment() || {}).pid === pid); }

  seatOf(ws) { const a = ws.deserializeAttachment() || {}; return a.pid ? this.pids.indexOf(a.pid) : -1; }

  view(s) {
    const g = this.g; if (!g) return null;
    const v = JSON.parse(JSON.stringify(g));
    v.p = g.p.map((p, k) => ({ name: p.name, bot: p.bot ? 1 : 0, away: p.away || p.off ? 1 : 0, id: k == s ? "me" : "p" + k }));
    if (g.h) v.h = g.h.map((h, k) => (k == s ? h : Array(h.length).fill(null)));
    v.pc = g.pile ? g.pile.length : 0; delete v.pile;
    return v;
  }

  sendAll(withGame) {
    const now = Date.now();
    for (const ws of this.ctx.getWebSockets()) {
      try {
        const s = this.seatOf(ws);
        ws.send(JSON.stringify(withGame ? { g: this.view(s), chat: this.chat, now } : { chat: this.chat, now }));
      } catch (e) {}
    }
  }

  async commit(stamp = true) {
    if (this.g && stamp) this.g.ts = Date.now();
    await this.ctx.storage.put({ g: this.g, pids: this.pids, chat: this.chat });
    this.sendAll(true);
    await this.schedule();
  }

  async schedule() {
    const g = this.g;
    if (!g || g.ph != "play") { await this.ctx.storage.deleteAlarm(); return; }
    G = g; const p = g.p[g.t];
    const at = p.bot || p.away || p.off ? Date.now() + 900 : (g.ts || Date.now()) + CF().tl * 1000 + 300;
    await this.ctx.storage.setAlarm(at);
  }

  async alarm() {
    const g = this.g; if (!g || g.ph != "play") return;
    G = g; const p = g.p[g.t];
    if (p.bot || p.away || p.off) botMove(g.t);
    else if (Date.now() >= (g.ts || 0) + CF().tl * 1000) autoMove(g.t);
    else return this.schedule();
    await this.commit(true);
  }

  async webSocketMessage(ws, raw) {
    let m; try { m = JSON.parse(raw); } catch (e) { return; }
    try { await this.handle(ws, m); }
    catch (e) { try { ws.send(JSON.stringify({ err: String((e && e.message) || e) })); } catch (x) {} }
  }

  async webSocketClose(ws) { await this.gone(ws); try { ws.close(1000, "bye"); } catch (e) {} this.voiceList(ws); }
  async webSocketError(ws) { await this.gone(ws); this.voiceList(ws); }

  // Sesli sohbet: kimin sesli sohbette olduğu bağlantının üzerinde tutulur, sunucu sadece
  // tarayıcılar arası bağlantı bilgisini (WebRTC teklif/cevap/ICE) ilgili oyuncuya iletir.
  voiceList(skip) {
    const socks = this.ctx.getWebSockets().filter((o) => o !== skip && o.readyState === 1);
    const vc = [...new Set(socks.filter((o) => (o.deserializeAttachment() || {}).v).map((o) => this.seatOf(o)).filter((k) => k >= 0))];
    const vm = [...new Set(socks.filter((o) => { const a = o.deserializeAttachment() || {}; return a.v && a.m; }).map((o) => this.seatOf(o)).filter((k) => k >= 0))];
    const msg = JSON.stringify({ vc, vm });
    for (const o of socks) { try { o.send(msg); } catch (e) {} }
  }

  async gone(ws) {
    const a = ws.deserializeAttachment() || {}; if (!a.pid || !this.g) return;
    const s = this.pids.indexOf(a.pid); if (s < 0) return;
    const still = this.ctx.getWebSockets().some((o) => o !== ws && o.readyState === 1 && (o.deserializeAttachment() || {}).pid === a.pid);
    if (still) return;
    if (this.g.ph == "lobby") { // bekleme odasında çıkan yer kaplamasın; geri gelince yeniden eklenir
      this.g.p.splice(s, 1); this.pids.splice(s, 1);
    } else this.g.p[s].off = 1; // oyunda yerini korur, geri dönünce kaldığı yerden devam eder
    await this.commit(false);
  }

  async handle(ws, m) {
    if (m.a == "hello") {
      const pid = String(m.pid || "").replace(/[^a-z0-9]/gi, "").slice(0, 40); if (pid.length < 8) fail("Geçersiz oyuncu.");
      ws.serializeAttachment({ pid });
      if (!this.g) this.g = { ph: "lobby", p: [], n: 1, tot: [], cfg: {} };
      const g = this.g; let s = this.pids.indexOf(pid);
      if (s < 0 && g.ph == "lobby") { // aynı isimle başka telefondan/tarayıcıdan gelen: eski kaydının yerine geçer
        const nm = cleanName(m.name).toLocaleLowerCase("tr");
        const d = g.p.findIndex((p, k) => p.name.toLocaleLowerCase("tr") == nm && !this.online(this.pids[k]));
        if (d >= 0) { this.pids[d] = pid; s = d; }
        else {
          const x = g.p.length >= 4 ? g.p.findIndex((p, k) => !this.online(this.pids[k])) : -1; // dolu ama bağlı olmayan varsa yerini aç
          if (x >= 0) { g.p.splice(x, 1); this.pids.splice(x, 1); }
        }
        if (s < 0 && g.p.length < 4) { g.p.push({ name: cleanName(m.name) }); this.pids.push(pid); s = g.p.length - 1; }
      }
      if (s < 0 && g.ph != "lobby") { // oyun başladıysa geç gelen arkadaş önce aynı isimli boş yere, sonra bota, sonra çıkmış birinin yerine oturur
        const nm = cleanName(m.name).toLocaleLowerCase("tr"), gone = (k) => !g.p[k].bot && !this.online(this.pids[k]);
        let b = g.p.findIndex((p, k) => gone(k) && p.name.toLocaleLowerCase("tr") == nm);
        if (b < 0) b = g.p.findIndex((p) => p.bot);
        if (b < 0) b = g.p.findIndex((p, k) => gone(k));
        if (b >= 0) { const old = g.p[b].name; g.p[b] = { name: cleanName(m.name) }; this.pids[b] = pid; s = b; g.last = g.p[b].name + " oyuna katıldı (" + old + " yerine)."; }
      }
      if (s >= 0) { const p = g.p[s]; const was = p.off || p.away; p.off = 0; p.away = 0; p.to = 0; if (g.ph == "lobby") p.name = cleanName(m.name); else if (was) g.last = p.name + " geri döndü."; }
      await this.commit(false); this.voiceList(); return;
    }
    const g = this.g; if (!g) fail("Oda bulunamadı.");
    G = g; const i = this.seatOf(ws);
    if (m.a == "say") {
      if (i < 0) fail("İzleyiciler mesaj gönderemez.");
      const t = cleanMsg(m.t); if (!t) return;
      this.chat.push({ id: Date.now() + "-" + rnd(1e6), k: i, t, ts: Date.now() }); this.chat = this.chat.slice(-8);
      await this.ctx.storage.put("chat", this.chat); this.sendAll(false); return;
    }
    if (i < 0) fail("İzleyicisin, oyuna katılamazsın.");
    if (m.a == "vjoin" || m.a == "vleave" || m.a == "vmute") {
      const at = ws.deserializeAttachment() || {};
      ws.serializeAttachment(Object.assign({}, at, m.a == "vmute" ? { m: m.m ? 1 : 0 } : { v: m.a == "vjoin" ? 1 : 0, m: 0 }));
      this.voiceList(); return;
    }
    if (m.a == "rtc") {
      const to = m.to, d = m.d; if (!Number.isInteger(to) || to == i || !d || JSON.stringify(d).length > 20000) return;
      const pid = this.pids[to], out = JSON.stringify({ rtc: { from: i, d } });
      for (const o of this.ctx.getWebSockets()) { const at = o.deserializeAttachment() || {}; if (at.pid === pid && at.v) { try { o.send(out); } catch (e) {} } }
      return;
    }
    if (m.a == "cfg") {
      if (i != 0) fail("Ev kurallarını oda sahibi değiştirir."); if (g.ph != "lobby") fail("Kurallar oyun başlamadan değişir.");
      const c = m.cfg || {}, out = {};
      for (const k of ["isl", "per10", "sol10", "lim2", "okal"]) out[k] = c[k] ? 1 : 0;
      out.tl = [20, 30, 45, 60].includes(+c.tl) ? +c.tl : 30;
      g.cfg = out; return this.commit(false);
    }
    if (m.a == "start") {
      if (i != 0) fail("Oyunu oda sahibi başlatır."); if (g.ph != "lobby") fail("Oyun zaten başladı.");
      while (g.p.length < 4) { g.p.push({ name: "Bot " + g.p.length, bot: 1 }); this.pids.push("bot" + g.p.length + "-" + rnd(1e9)); }
      g.tot = g.p.map(() => 0); g.n = 1; g.last = ""; g.cats = {}; g.hist = []; g.sm = null;
      deal(); return this.commit(true);
    }
    if (m.a == "new") {
      if (g.ph != "end") fail("Oyun henüz bitmedi.");
      const keep = g.p.map((p, k) => k).filter((k) => !g.p[k].bot && this.online(this.pids[k])); // sadece şu an bağlı olanlar kalır
      this.g = { ph: "lobby", p: keep.map((k) => ({ name: g.p[k].name })), n: 1, tot: [], cfg: g.cfg || {} };
      this.pids = keep.map((k) => this.pids[k]); return this.commit(false);
    }
    if (g.ph != "play") fail("Oyun başlamadı.");
    if (g.t != i) fail("Sıra sende değil.");
    const p = g.p[i], h = g.h[i]; p.away = 0; p.to = 0; p.off = 0;
    const q = (i + g.p.length - 1) % g.p.length;
    switch (m.a) {
      case "draw":
        if (g.d) fail("Bu tur zaten taş aldın.");
        if (!g.pile.length) { endDraw(); break; }
        h.push(g.pile.pop()); g.d = 1; g.dd = null; g.ly = 0; break;
      case "take": {
        if (g.d) fail("Bu tur zaten taş aldın.");
        if (g.lk != null && g.ds[q].at(-1) === g.lk) fail("İşlek atılan taş alınamaz, desteden çek.");
        const t = g.ds[q].pop(); if (t == null) fail("Soldaki oyuncunun atığı yok.");
        h.push(t); g.d = 1; g.dd = t; g.ly = 0; break;
      }
      case "ub":
        if (g.dd == null || g.ly || !h.includes(g.dd)) fail("Taşı geri bırakamazsın.");
        h.splice(h.indexOf(g.dd), 1); g.ds[q].push(g.dd); g.d = 0; g.dd = null; break;
      case "open": {
        if (!g.d) fail("Önce taş çek.");
        const stg = Array.isArray(m.stg) ? m.stg : [];
        const all = stg.flat();
        if (stg.some((x) => !Array.isArray(x)) || !all.every(isTile) || new Set(all).size != all.length || !all.every((t) => h.includes(t))) fail("Geçersiz per bilgisi.");
        doOpen(i, stg); break;
      }
      case "disc": {
        if (!g.d) fail("Önce taş çek.");
        const t = m.t; if (!isTile(t) || !h.includes(t)) fail("Bu taş elinde değil.");
        if (g.dd != null && h.includes(g.dd)) fail("Soldan aldığın taşı kullanmadan atamazsın: açmalı, perine koymalı veya bir pere işlemelisin.");
        discard(i, t); break;
      }
      case "work": case "swap": {
        if (!g.d) fail("Önce taş çek.");
        const t = m.t, k = m.k; if (!isTile(t) || !h.includes(t) || !Number.isInteger(k)) fail("Geçersiz hamle.");
        if (m.a == "work") work(i, k, t); else swapW(i, k, t); break;
      }
      default: fail("Bilinmeyen hamle.");
    }
    return this.commit(true);
  }
}
