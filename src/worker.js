// 51 Okey — Cloudflare Worker + Durable Object (her oda bir Durable Object)
// Taşları sunucu karıştırır ve dağıtır, hamleleri sunucu doğrular.
// Her oyuncuya yalnızca kendi eli gönderilir.
import { DurableObject } from "cloudflare:workers";
import { useGame, CF, fail, rnd, deal, nextHand, discard, doOpen, work, swapW, endDraw, botMove, autoMove, hintFor } from "./rules.js";

const CODE_RE = /[^A-Z0-9]/g;
const ACC_W = { b: 1, hk: 3, k: 3, g: 5, f: 10, t: 25 }; // aksesuarların açıldığı birincilik sayısı
const knockMs = () => Math.min(20000, CF().tl * 1000 * 2 / 3); // masaya vur düğmesi sürenin 20. saniyesinde açılır
const RECON_MS = 30000; // bağlantısı kopan oyuncuya geri dönmesi için tanınan süre (bot onayı bundan sonra)
// Yönetici sayfası: gizli anahtarın yalnızca SHA-256 özeti burada (anahtarın kendisi repoda yok)
const ADMIN_HASH = "ff4d638396306f9e12f6343a418e80c978b4d2f80a99f34ba5955389c93f4e54";
const MODES = ["bot", "oda", "prac", "izle", "sesli"];
async function sha256hex(t) { return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t))), (b) => b.toString(16).padStart(2, "0")).join(""); }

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
    if (url.pathname === "/uph") return env.USERS.get(env.USERS.idFromName("all")).fetch(req); // arkadaş listesindeki profil fotoğrafı
    if (url.pathname === "/u") { // profiller ve arkadaşlar: tek bir Durable Object
      if (req.headers.get("Upgrade") !== "websocket") return new Response("WebSocket gerekli", { status: 426 });
      return env.USERS.get(env.USERS.idFromName("all")).fetch(req);
    }
    return env.ASSETS.fetch(req);
  },
};

/* ------------------------------------------------------------------ */
/* Oda (Durable Object)                                                */
/* ------------------------------------------------------------------ */
const UI_KEYS = ["diz", "cift", "say"];
const isTile = (t) => Number.isInteger(t) && t >= 0 && t < 106;
const cleanName = (s) => String(s || "Oyuncu").replace(/[<>&"'`]/g, "").trim().slice(0, 14) || "Oyuncu";
const cleanMsg = (s) => String(s || "").replace(/[<>&"'`]/g, "").trim().slice(0, 40);

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.g = null; this.pids = []; this.chat = []; this.st = { p: {}, games: [] }; this.tr = null;
    ctx.blockConcurrencyWhile(async () => {
      this.tr = (await ctx.storage.get("tr")) || null; // turnuva masası: {tid, ps (oyuncu kimlikleri), lb (etiket), sent}
      this.st = (await ctx.storage.get("st")) || this.st;
      this.g = (await ctx.storage.get("g")) || null;
      this.pids = (await ctx.storage.get("pids")) || [];
      this.chat = (await ctx.storage.get("chat")) || [];
    });
  }

  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === "/tinit" && req.method === "POST") { // yalnızca Users nesnesinden (dışarıdan bu yola ulaşılamaz)
      const d = await req.json();
      this.tr = { tid: String(d.tid), ps: (d.ps || []).map(String), lb: String(d.lb || "Turnuva"), sent: 0 };
      this.g = { ph: "lobby", p: [], n: 1, tot: [], cfg: {}, inv: (d.inv || []).map((x) => ({ c: String(x.c), n: cleanName(x.n) })) }; this.pids = [];
      await this.ctx.storage.put({ tr: this.tr, g: this.g, pids: this.pids }); return new Response("ok");
    }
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
    v.p = g.p.map((p, k) => ({ name: p.name, bot: p.bot ? 1 : 0, away: p.away || p.off ? 1 : 0, id: k == s ? "me" : "p" + k, fc: p.fc || "",
      on: this.online(this.pids[k]) ? 1 : 0, sk: p.sk ?? k, rw: p.off && p.oa ? Math.max(0, p.oa + RECON_MS - Date.now()) : 0, /* rw: bağlantı koptu, geri dönmesi için kalan bekleme */ bk: p.ok ? 1 : 0, // bk: oda sahibi yerine botun oynamasını onayladı
      fr: g.ph != "lobby" && (p.bot || !this.online(this.pids[k])) ? 1 : 0 }));
    v.own = this.owner(); v.ws = this.watchers(); if (this.tr) v.tr = { lb: this.tr.lb };
    if (g.h) v.h = g.h.map((h, k) => (k == s ? h : Array(h.length).fill(null)));
    v.pc = g.pile ? g.pile.length : 0; delete v.pile;
    if (g.ph == "lobby" || g.ph == "end") v.st = this.st; // odanın kalıcı puan tablosu (oyun sırasında gönderilmez)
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

  // Oyun bitince sonucu odanın kalıcı tablosuna yaz (51'de en az puan kazanır).
  record() {
    const g = this.g; if (!g || g.ph != "end" || g.rec) return; g.rec = 1;
    const key = (n) => n.toLocaleLowerCase("tr");
    // Eşli oyunda karşılıklı oturanlar (0-2, 1-3) takımdır: takım puanı toplanır, az olan takımın ikisi de kazanır
    const es = (g.cfg || {}).es && g.p.length == 4, sc = (k) => (es ? g.tot[k] + g.tot[(k + 2) % 4] : g.tot[k]), best = Math.min(...g.p.map((_, k) => sc(k)));
    g.p.forEach((p, k) => {
      if (p.bot) return;
      const e = this.st.p[key(p.name)] || (this.st.p[key(p.name)] = { n: p.name, g: 0, w: 0, t: 0, b: null });
      e.n = p.name; e.g++; e.t += g.tot[k]; if (sc(k) == best) e.w++; e.b = e.b == null ? g.tot[k] : Math.min(e.b, g.tot[k]);
    });
    this.st.games.push({ d: Date.now(), r: g.p.map((p, k) => ({ n: p.name, t: g.tot[k], bot: p.bot ? 1 : 0 })) });
    this.st.games = this.st.games.slice(-20); this.st.n = (this.st.n || 0) + 1;
  }

  async commit(stamp = true) {
    if (this.g && stamp) { this.g.ts = Date.now(); if (this.g.gr && this.g.ts < this.g.gr) this.g.ts = this.g.gr; }
    this.record();
    if (this.tr && !this.tr.sent && this.g && this.g.ph == "end") { // turnuva masası bitti: sonuçlar turnuvaya
      this.tr.sent = 1; const g = this.g;
      const res = this.tr.ps.map((pid) => { const k = this.pids.indexOf(pid); return { pid, t: k >= 0 && !g.p[k].bot ? g.tot[k] : null }; });
      try { await this.env.USERS.get(this.env.USERS.idFromName("all")).fetch("https://in/tres", { method: "POST", body: JSON.stringify({ tid: this.tr.tid, res }) }); } catch (e) { this.tr.sent = 0; }
      await this.ctx.storage.put({ tr: this.tr });
    }
    await this.ctx.storage.put({ g: this.g, pids: this.pids, chat: this.chat, st: this.st });
    this.sendAll(true);
    await this.schedule();
  }

  // Masadaki bütün insan oyuncuların bağlantısı koptuysa oyun durur (botlar kendi kendine oynamaz)
  // Bekleme odasında koltuklar (sk 0-3, sıra yönünde). Oda sahibi (g.p[0]) hep 0'da: sahibi değişirse herkes döner.
  freeSk() { const u = new Set(this.g.p.map((p) => p.sk)); return [0, 1, 2, 3].find((k) => !u.has(k)); }
  normSk() {
    const g = this.g; if (!g || g.ph != "lobby" || !g.p.length) return;
    g.p.forEach((p, k) => { if (!Number.isInteger(p.sk)) p.sk = k; });
    const r = g.p[0].sk; if (r) g.p.forEach((p) => (p.sk = (p.sk - r + 4) % 4));
  }
  // Masayı izleyenler (yancı masası)
  watchers() {
    const seen = new Set(), out = [];
    for (const o of this.ctx.getWebSockets()) {
      if (o.readyState !== 1) continue; const a = o.deserializeAttachment() || {};
      if (!a.pid || this.pids.includes(a.pid) || seen.has(a.pid)) continue; seen.add(a.pid); out.push(a.nm || "İzleyici");
    }
    return out;
  }
  // Onay veren "oda sahibi": masadaki ilk bağlı insan oyuncu (asıl sahibi çıktıysa sıradaki)
  owner() { const g = this.g; if (!g) return -1; return g.p.findIndex((p, k) => !p.bot && !p.off && this.online(this.pids[k])); }
  // Arkadaşın yerine bot ancak oda sahibi onaylarsa oynar
  botFor(p) { return p.bot || ((p.away || p.off) && p.ok); }
  paused() { const g = this.g; return !!g && (g.ph == "play" || g.ph == "ara") && g.p.every((p) => p.bot || p.off); }
  async schedule() {
    const g = this.g;
    if (this.paused()) { await this.ctx.storage.deleteAlarm(); return; }
    if (g && g.ph == "ara") { await this.ctx.storage.setAlarm(g.au || Date.now()); return; } // el arası bitince yeni el
    if (!g || g.ph != "play") { await this.ctx.storage.deleteAlarm(); return; }
    useGame(g); const p = g.p[g.t];
    if (p.off && !p.ok) { await this.ctx.storage.deleteAlarm(); return; } // bağlantısı kopan arkadaş: onay ya da dönüş beklenir
    const at = p.bot ? Math.max((g.ts || Date.now()) + CF().bd * 1000, Date.now() + 300, (g.gr || 0) + 400) // botlar düşünür gibi 5 sn bekler
      : this.botFor(p) ? Math.max(Date.now() + 900, (g.gr || 0) + 400) : (g.ts || Date.now()) + CF().tl * 1000 + 300;
    await this.ctx.storage.setAlarm(at);
  }

  async alarm() {
    const g = this.g;
    if (this.paused()) return;
    if (g && g.ph == "ara") { if (Date.now() < (g.au || 0) - 50) return this.schedule(); useGame(g); nextHand(); return this.commit(true); }
    if (!g || g.ph != "play") return;
    useGame(g); const p = g.p[g.t];
    if (this.botFor(p)) botMove(g.t);
    else if (p.off) return;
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
  // Ses kimliği: masadakiler için koltuk numarası, izleyiciler için bağlantıya özel 10 ve üstü bir sayı.
  vid(ws) { const s = this.seatOf(ws); if (s >= 0) return s; const a = ws.deserializeAttachment() || {}; return a.vi || -1; }
  voiceList(skip) {
    const socks = this.ctx.getWebSockets().filter((o) => o !== skip && o.readyState === 1), on = socks.filter((o) => (o.deserializeAttachment() || {}).v);
    const vc = [...new Set(on.map((o) => this.vid(o)).filter((k) => k >= 0))];
    const vm = [...new Set(on.filter((o) => (o.deserializeAttachment() || {}).m).map((o) => this.vid(o)).filter((k) => k >= 0))];
    const vn = {}; on.forEach((o) => { const k = this.vid(o); if (k >= 10) vn[k] = (o.deserializeAttachment() || {}).nm || "İzleyici"; });
    for (const o of socks) { try { o.send(JSON.stringify({ vc, vm, vn, me: this.vid(o) })); } catch (e) {} }
  }

  async gone(ws) {
    const a = ws.deserializeAttachment() || {}; if (!a.pid || !this.g) return;
    const s = this.pids.indexOf(a.pid); if (s < 0) { this.sendAll(true); return; } // izleyici çıktı: yancı masası güncellensin
    const still = this.ctx.getWebSockets().some((o) => o !== ws && o.readyState === 1 && (o.deserializeAttachment() || {}).pid === a.pid);
    if (still) return;
    if (this.g.ph == "lobby") { // bekleme odasında çıkan yer kaplamasın; geri gelince yeniden eklenir
      this.g.p.splice(s, 1); this.pids.splice(s, 1); this.normSk();
    } else {
      this.g.p[s].off = 1; this.g.p[s].oa = Date.now(); // oyunda yerini korur, geri dönünce kaldığı yerden devam eder
      if (this.paused() && !this.g.pz) this.g.pz = Date.now(); // herkes çıktı: oyun bekler
    }
    await this.commit(false);
  }

  async handle(ws, m) {
    if (m.a == "hello") {
      const pid = String(m.pid || "").replace(/[^a-z0-9]/gi, "").slice(0, 40); if (pid.length < 8) fail("Geçersiz oyuncu.");
      const fc = String(m.fc || "").toUpperCase().replace(CODE_RE, "").slice(0, 6);
      ws.serializeAttachment({ pid, nm: cleanName(m.name), vi: 10 + rnd(1e6), fc });
      if (!this.g) this.g = { ph: "lobby", p: [], n: 1, tot: [], cfg: {} };
      const g = this.g; let s = this.pids.indexOf(pid);
      if (s < 0 && g.ph == "lobby") { // aynı isimle başka telefondan/tarayıcıdan gelen: eski kaydının yerine geçer
        const nm = cleanName(m.name).toLocaleLowerCase("tr");
        const d = g.p.findIndex((p, k) => p.name.toLocaleLowerCase("tr") == nm && !this.online(this.pids[k]));
        const trOk = !this.tr || this.tr.ps.includes(pid), auto = trOk && (this.tr || !m.pick || !g.p.length); // turnuva: sadece turnuva oyuncuları oturur (kendiliğinden)
        if (d >= 0 && trOk) { this.pids[d] = pid; s = d; }
        else if (auto) { // pick: davetle/linkle gelen kendi koltuğunu seçer (önce izler)
          const x = g.p.length >= 4 ? g.p.findIndex((p, k) => !this.online(this.pids[k])) : -1; // dolu ama bağlı olmayan varsa yerini aç
          if (x >= 0) { g.p.splice(x, 1); this.pids.splice(x, 1); this.normSk(); }
        }
        if (s < 0 && auto && g.p.length < 4) { g.p.push({ name: cleanName(m.name), sk: this.freeSk() }); this.pids.push(pid); s = g.p.length - 1; this.normSk(); }
      }
      if (s < 0 && g.ph != "lobby") { // oyun sürüyorsa: kendi yerinden düşen (aynı isim) geri oturur; diğerleri izleyici olarak girer, "Oyuna otur" ile kendisi oturur
        const nm = cleanName(m.name).toLocaleLowerCase("tr");
        const b = g.p.findIndex((p, k) => !p.bot && !this.online(this.pids[k]) && p.name.toLocaleLowerCase("tr") == nm);
        if (b >= 0) { this.pids[b] = pid; s = b; }
      }
      const wasP = s >= 0 && g.pz;
      if (wasP) { // durmuş oyun: süreler kaldığı yerden devam etsin
        const dt = Date.now() - g.pz; for (const k of ["ts", "au", "gr"]) if (g[k]) g[k] += dt; delete g.pz;
      }
      if (s >= 0) { const p = g.p[s]; const was = p.off || p.away; p.off = 0; p.away = 0; p.to = 0; p.ok = 0; if (fc) p.fc = fc; if (g.ph == "lobby") p.name = cleanName(m.name); else if (was) g.last = p.name + (wasP ? " geri döndü, oyun kaldığı yerden devam ediyor." : " geri döndü."); }
      await this.commit(false); this.voiceList(); return;
    }
    const g = this.g; if (!g) fail("Oda bulunamadı.");
    useGame(g); const i = this.seatOf(ws);
    if (m.a == "bok") { // oda sahibi: bağlantısı kopan/oynamayan arkadaşın yerine bot oynasın
      if (i < 0 || i != this.owner()) fail("Bunu oda sahibi onaylar.");
      const k = +m.k, p = g.p[k]; if (!p || p.bot || !(p.off || p.away)) fail("Bu oyuncu şu an masada.");
      if (p.off && p.oa && Date.now() - p.oa < RECON_MS) fail(p.name + " geri bağlanabilir, " + Math.ceil((p.oa + RECON_MS - Date.now()) / 1000) + " sn daha bekleniyor.");
      p.ok = 1; g.last = "Oda sahibi onayladı: " + p.name + " dönene kadar yerine bot oynuyor.";
      return this.commit(false);
    }
    if (m.a == "say") {
      if (i < 0) fail("İzleyiciler mesaj gönderemez.");
      const t = cleanMsg(m.t); if (!t) return;
      this.chat.push({ id: Date.now() + "-" + rnd(1e6), k: i, t, ts: Date.now() }); this.chat = this.chat.slice(-8);
      await this.ctx.storage.put("chat", this.chat); this.sendAll(false); return;
    }
    // Masaya emoji tepkisi: kaydedilmez, sadece anlık yayınlanır
    if (m.a == "rx") {
      if (i < 0) fail("İzleyiciler tepki gönderemez.");
      const e = RX.includes(m.e) ? m.e : null; if (!e) return;
      const to = Number.isInteger(m.to) && m.to >= 0 && m.to < g.p.length ? m.to : -1;
      const pk = Number.isInteger(m.pk) && m.pk >= 0 && m.pk < (g.tb || []).length ? m.pk : -1;
      const now = Date.now(), at = ws.deserializeAttachment() || {};
      if (now - (at.rxt || 0) < 600) return;
      ws.serializeAttachment({ ...at, rxt: now });
      const out = JSON.stringify({ rx: { f: i, e, to, pk, id: now + "-" + rnd(1e6) } });
      for (const o of this.ctx.getWebSockets()) { try { if (o.readyState === 1) o.send(out); } catch (x) {} }
      return;
    }
    // Masaya vur: sırası gelen uzun düşünürken (20. saniyeden sonra) diğer oyuncular bir kez "Hadi oyna!" diyebilir
    if (m.a == "knock") {
      if (i < 0) fail("İzleyiciler masaya vuramaz.");
      const p = g.p[g.t]; if (g.ph != "play" || g.pz || g.t == i || !p || p.bot || p.away || p.off) return;
      const now = Date.now(), el = now - (g.ts || now);
      if (el < knockMs()) fail("Masaya vurmak için " + Math.ceil((knockMs() - el) / 1000) + " sn daha bekle.");
      const at = ws.deserializeAttachment() || {}, key = g.t + ":" + g.ts;
      if (at.knk == key) fail("Bu turda zaten masaya vurdun.");
      ws.serializeAttachment({ ...at, knk: key });
      const out = JSON.stringify({ kn: { f: i, to: g.t, id: now + "-" + rnd(1e6) } });
      for (const o of this.ctx.getWebSockets()) { try { if (o.readyState === 1) o.send(out); } catch (x) {} }
      return;
    }
    // Sesli sohbet: izleyiciler de katılabilir
    if (m.a == "vjoin" || m.a == "vleave" || m.a == "vmute") {
      const at = ws.deserializeAttachment() || {};
      ws.serializeAttachment(Object.assign({}, at, m.a == "vmute" ? { m: m.m ? 1 : 0 } : { v: m.a == "vjoin" ? 1 : 0, m: 0 }));
      this.voiceList(); return;
    }
    if (m.a == "rtc") {
      const me = this.vid(ws), to = m.to, d = m.d; if (!Number.isInteger(to) || to == me || !d || JSON.stringify(d).length > 20000) return;
      const out = JSON.stringify({ rtc: { from: me, d } });
      for (const o of this.ctx.getWebSockets()) { const at = o.deserializeAttachment() || {}; if (at.v && o.readyState === 1 && this.vid(o) === to) { try { o.send(out); } catch (e) {} } }
      return;
    }
    if (m.a == "sitl") { // bekleme odasında koltuk seç (izliyorsan otur, oturuyorsan yer değiştir)
      if (g.ph != "lobby") fail("Oyun başladı; boş yer için \"Oyuna otur\"u kullan.");
      if (this.tr && !this.tr.ps.includes((ws.deserializeAttachment() || {}).pid)) fail("Bu bir turnuva masası; sadece bu masanın oyuncuları oturur.");
      const sk = m.s; if (![0, 1, 2, 3].includes(sk)) fail("Geçersiz yer.");
      const o = g.p.findIndex((p) => p.sk === sk);
      if (o >= 0 && o != i) {
        if (this.online(this.pids[o])) fail("Bu yer dolu.");
        if (o == 0) fail("Bu yer oda sahibinin.");
        g.p.splice(o, 1); this.pids.splice(o, 1);
      }
      const at = ws.deserializeAttachment() || {}, me = this.pids.indexOf(at.pid);
      if (me >= 0) { if (me == 0) fail("Oda sahibi yer değiştiremez, diğerleri onun etrafına oturur."); g.p[me].sk = sk; }
      else { if (g.p.length >= 4) fail("Masa dolu."); g.p.push({ name: cleanName(at.nm), sk, fc: at.fc || "" }); this.pids.push(at.pid); }
      this.normSk(); await this.commit(false); this.voiceList(); return;
    }
    if (m.a == "stand") { // izleyici moduna geç
      if (i < 0) return;
      if (g.ph == "lobby") { g.p.splice(i, 1); this.pids.splice(i, 1); this.normSk(); }
      else { // oyun sürüyorsa yerine bot geçer; istediğinde "Oyuna otur" ile geri döner
        const nm = g.p[i].name; g.p[i] = { name: "Bot " + i, bot: 1 }; this.pids[i] = "bot" + i + "-" + rnd(1e9);
        g.last = nm + " izleyiciye geçti, yerine bot oynuyor.";
      }
      await this.commit(false); this.voiceList(); return;
    }
    if (m.a == "sit") { // izleyici boş yere (bot ya da bağlantısı kopmuş oyuncunun yeri) kendisi oturur
      if (i >= 0) fail("Zaten masadasın.");
      if (this.tr && !this.tr.ps.includes((ws.deserializeAttachment() || {}).pid)) fail("Bu bir turnuva masası; sadece bu masanın oyuncuları oturur.");
      if (g.ph == "lobby") fail("Oyun başlamadı, odaya yeniden gir.");
      const k = m.k, p = g.p[k];
      if (!Number.isInteger(k) || !p) fail("Geçersiz yer.");
      if (!p.bot && this.online(this.pids[k])) fail("Bu yer dolu.");
      const at = ws.deserializeAttachment() || {}, nm = cleanName(at.nm), old = p.name;
      g.p[k] = { name: nm, fc: at.fc || "" }; this.pids[k] = at.pid; g.last = nm + " oyuna katıldı (" + old + " yerine).";
      await this.commit(g.t == k && g.ph == "play"); this.voiceList(); return;
    }
    if (i < 0) fail("İzleyicisin, oyuna katılmak için \"Oyuna otur\"a bas.");
    if (m.a == "bd") { // botların düşünme süresi: oda sahibi oyun sırasında da değiştirebilir
      if (i != 0) fail("Bu ayarı oda sahibi değiştirir.");
      g.cfg = Object.assign({}, g.cfg, { bd: [1, 3, 5, 8].includes(+m.v) ? +m.v : 5 }); return this.commit(false);
    }
    if (m.a == "ui") { // masadaki yardımcı düğmeler: oda sahibi her an açıp kapatabilir, herkes için geçerli
      if (i != 0) fail("Bu ayarı oda sahibi değiştirir.");
      if (!UI_KEYS.includes(m.k)) fail("Bilinmeyen ayar.");
      g.cfg = Object.assign({}, g.cfg, { [m.k]: m.v ? 1 : 0 }); return this.commit(false);
    }
    if (m.a == "cfg") {
      if (i != 0) fail("Ev kurallarını oda sahibi değiştirir."); if (g.ph != "lobby") fail("Kurallar oyun başlamadan değişir.");
      const c = m.cfg || {}, out = {};
      for (const k of ["isl", "per10", "sol10", "lim2", "okal", "es"]) out[k] = c[k] ? 1 : 0; // es: eşli (2'ye 2) oyun
      for (const k of UI_KEYS) if ((g.cfg || {})[k] !== undefined) out[k] = g.cfg[k];
      out.tl = [20, 30, 45, 60].includes(+c.tl) ? +c.tl : 30;
      out.bd = [1, 3, 5, 8].includes(+c.bd) ? +c.bd : 5; // botların düşünme süresi (sn)
      if ((g.cfg || {}).hint) out.hint = 1;
      g.cfg = out; return this.commit(false);
    }
    if (m.a == "winv" || m.a == "winx") { // bekleme odası: davet edilen arkadaşlar listesi
      if (g.ph != "lobby") fail("Oyun başladı.");
      const c = String(m.c || "").toUpperCase().replace(CODE_RE, "").slice(0, 6); if (!c) fail("Geçersiz davet.");
      g.inv = (g.inv || []).filter((x) => x.c != c);
      if (m.a == "winv") g.inv = g.inv.concat({ c, n: cleanName(m.n) }).slice(-6);
      return this.commit(false);
    }
    if (m.a == "start") {
      if (i != 0) fail("Oyunu oda sahibi başlatır."); if (g.ph != "lobby") fail("Oyun zaten başladı.");
      const wait = (g.inv || []).filter((x) => !g.p.some((p) => p.fc == x.c));
      if (wait.length && !m.force) fail("Davet ettiğin arkadaşlar henüz gelmedi: " + wait.map((x) => x.n).join(", ") + ".");
      g.inv = [];
      { // koltuk sırasına diz: oyun sırası masadaki yerlere göre
        this.normSk(); const ord = g.p.map((p, k) => k).sort((a, b) => (g.p[a].sk ?? a) - (g.p[b].sk ?? b));
        const P = ord.map((k) => g.p[k]), I = ord.map((k) => this.pids[k]), byS = new Map(P.map((p, k) => [p.sk ?? k, k]));
        const np = [], ni = [];
        for (let sk = 0; sk < 4; sk++) { if (byS.has(sk)) { const k = byS.get(sk); np.push(P[k]); ni.push(I[k]); } else { np.push({ name: "Bot " + sk, bot: 1 }); ni.push("bot" + sk + "-" + rnd(1e9)); } }
        g.p = np.map((p) => { const q = { ...p }; delete q.sk; return q; }); this.pids = ni;
      }
      if (m.prac && g.p.filter((p) => !p.bot).length == 1) g.cfg = { ...(g.cfg || {}), hint: 1, tl: 60 }; // alıştırma: ipuçlu, bol süreli
      while (g.p.length < 4) { g.p.push({ name: "Bot " + g.p.length, bot: 1 }); this.pids.push("bot" + g.p.length + "-" + rnd(1e9)); }
      g.tot = g.p.map(() => 0); g.n = 1; g.last = ""; g.cats = {}; g.hist = []; g.sm = null;
      deal(); return this.commit(true);
    }
    if (m.a == "again") { // rövanş: aynı masa, aynı oyuncular, puanlar sıfırdan
      if (g.ph != "end") fail("Oyun henüz bitmedi.");
      if (this.tr) fail("Turnuva masasında rövanş yok; sonuç turnuvaya yazıldı.");
      g.tot = g.p.map(() => 0); g.n = 1; g.last = "Rövanş başladı!"; g.cats = {}; g.hist = []; g.sm = null; g.rec = 0;
      deal(); return this.commit(true);
    }
    if (m.a == "new") {
      if (g.ph != "end") fail("Oyun henüz bitmedi.");
      if (this.tr) fail("Turnuva masası; yeni oyun için ana sayfaya dön.");
      const keep = g.p.map((p, k) => k).filter((k) => !g.p[k].bot && this.online(this.pids[k])); // sadece şu an bağlı olanlar kalır
      this.g = { ph: "lobby", p: keep.map((k, j) => ({ name: g.p[k].name, fc: g.p[k].fc || "", sk: j })), n: 1, tot: [], cfg: g.cfg || {} };
      this.pids = keep.map((k) => this.pids[k]); return this.commit(false);
    }
    if (g.ph == "ara") fail("Yeni el dağıtılıyor, biraz bekle.");
    if (g.ph != "play") fail("Oyun başlamadı.");
    if (g.t != i) fail("Sıra sende değil.");
    if (m.a == "hint") {
      if (!(g.cfg || {}).hint) fail("İpucu sadece alıştırma masasında var.");
      ws.send(JSON.stringify({ hint: { ...hintFor(i), n: g.n, d: g.d, c: g.h[i].length } })); return;
    }
    const p = g.p[i], h = g.h[i]; p.away = 0; p.to = 0; p.off = 0; p.ok = 0;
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
        h.push(t); g.d = 1; g.dd = t; g.ly = 0; (g.tk = g.tk || []).push({ k: i, t }); break;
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
        if (m.a == "work") work(i, k, t, m.sd == "l" || m.sd == "r" ? m.sd : null); else swapW(i, k, t); break;
      }
      default: fail("Bilinmeyen hamle.");
    }
    return this.commit(true);
  }
}

/* ------------------------------------------------------------------ */
/* Profiller ve arkadaşlar (tek Durable Object)                         */
/* Hesap yok: cihazın gizli kimliği (pid) profilin anahtarıdır, herkese */
/* görünen ise 6 haneli arkadaş kodudur. Arkadaşlık karşılıklıdır.      */
/* Davetler arkadaşın açık bağlantılarına anında gider; kapalıysa       */
/* uygulamayı açınca görür (15 dakika geçerli).                         */
/* ------------------------------------------------------------------ */
const cleanRoom = (r) => String(r || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
const FC = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const RX = ["👏", "😂", "😡", "🔥", "😮", "👍", "🙈", "😭"];
const INV_MS = 15 * 60 * 1000;
/* ---- Telefon bildirimi (Web Push: VAPID + RFC 8291 aes128gcm), harici kütüphane yok ---- */
const b64u = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const ub64 = (s) => Uint8Array.from(atob(String(s).replace(/-/g, "+").replace(/_/g, "/") + "===".slice((String(s).length + 3) % 4)), (c) => c.charCodeAt(0));
const cat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let k = 0; for (const x of a) { o.set(x, k); k += x.length; } return o; };
const te = (t) => new TextEncoder().encode(t);
// Sadece bilinen bildirim servislerine istek atılır
const PUSH_HOSTS = /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|push\.services\.mozilla\.com|[a-z0-9.-]+\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)$/;
export function pushOk(s) {
  try {
    const u = new URL(s.endpoint);
    return u.protocol == "https:" && PUSH_HOSTS.test(u.hostname) && s.endpoint.length < 1000 && ub64(s.keys.p256dh).length == 65 && ub64(s.keys.auth).length == 16;
  } catch (e) { return false; }
}
async function hkdf(salt, ikm, info, n) {
  const k = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, k, n * 8));
}
export async function pushEncrypt(sub, text) {
  const ua = ub64(sub.keys.p256dh), auth = ub64(sub.keys.auth);
  const eph = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const as = new Uint8Array(await crypto.subtle.exportKey("raw", eph.publicKey));
  const uk = await crypto.subtle.importKey("raw", ua, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const sec = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uk }, eph.privateKey, 256));
  const ikm = await hkdf(auth, sec, cat(te("WebPush: info\0"), ua, as), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, te("Content-Encoding: aes128gcm\0"), 16), nonce = await hkdf(salt, ikm, te("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, key, cat(te(text), new Uint8Array([2]))));
  return cat(salt, new Uint8Array([0, 0, 16, 0]), new Uint8Array([65]), as, ct);
}
export async function vapidAuth(vk, endpoint, sub) {
  const key = await crypto.subtle.importKey("jwk", vk.jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const h = b64u(te(JSON.stringify({ typ: "JWT", alg: "ES256" }))), p = b64u(te(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub })));
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, te(h + "." + p));
  return "vapid t=" + h + "." + p + "." + b64u(sig) + ", k=" + vk.pub;
}

export class Users extends DurableObject {
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === "/uph") { // küçük profil fotoğrafı (arkadaş koduyla); v= değişince tarayıcı yenisini alır
      const fp = await this.ctx.storage.get("c:" + String(url.searchParams.get("c") || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6));
      const d = fp && (await this.ctx.storage.get("f:" + fp));
      if (!d) return new Response("Yok", { status: 404 });
      const b = Uint8Array.from(atob(d), (ch) => ch.charCodeAt(0));
      return new Response(b, { headers: { "content-type": "image/jpeg", "cache-control": "public, max-age=31536000, immutable" } });
    }
    if (url.pathname === "/tres" && req.method === "POST") { await this.tRes(await req.json()); return new Response("ok"); } // turnuva masası sonucu (yalnızca Room'dan)
    if (url.protocol == "https:") this.org = url.origin;
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ pid: "" });
    return new Response(null, { status: 101, webSocket: client });
  }
  async vapid() {
    if (this.vk) return this.vk;
    let vk = await this.ctx.storage.get("vapid");
    if (!vk) {
      const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
      vk = { jwk: await crypto.subtle.exportKey("jwk", kp.privateKey), pub: b64u(await crypto.subtle.exportKey("raw", kp.publicKey)) };
      await this.ctx.storage.put("vapid", vk);
    }
    return (this.vk = vk);
  }
  // Uygulaması ekranda açık değilse arkadaşın telefonuna bildirim gönder
  async notify(fp, f, data) {
    if (!(f.ps || []).length || this.socks(fp).some((o) => (o.deserializeAttachment() || {}).v)) return 0;
    const vk = await this.vapid(), body = JSON.stringify(data), bad = []; let n = 0;
    for (const s of f.ps) {
      try {
        const r = await fetch(s.endpoint, { method: "POST", headers: { authorization: await vapidAuth(vk, s.endpoint, this.org || "https://okey51.workers.dev"), ttl: "900", urgency: "high", "content-encoding": "aes128gcm", "content-type": "application/octet-stream" }, body: await pushEncrypt(s, body) });
        if (r.status == 404 || r.status == 410) bad.push(s.endpoint); else if (r.ok) n++;
      } catch (e) {}
    }
    if (bad.length) { f.ps = f.ps.filter((s) => !bad.includes(s.endpoint)); await this.ctx.storage.put("p:" + fp, f); }
    return n;
  }
  socks(pid) { return this.ctx.getWebSockets().filter((o) => o.readyState === 1 && (o.deserializeAttachment() || {}).pid === pid); }
  async prof(pid) { return pid ? (await this.ctx.storage.get("p:" + pid)) || null : null; }
  async state(pid) {
    const p = await this.prof(pid); if (!p) return { me: null };
    const fr = [];
    for (const c of p.fr || []) {
      const fp = await this.ctx.storage.get("c:" + c); const f = fp && (await this.prof(fp));
      if (f) { const ss = this.socks(fp), st = f.st || {}; fr.push({ c, n: f.name, on: ss.length ? 1 : 0, pl: ss.some((o) => (o.deserializeAttachment() || {}).r) ? 1 : 0, pv: f.pv || 0, pn: (f.ps || []).length ? 1 : 0, ac: f.acc || "", s: { n: st.n || 0, w: st.w || 0, pt: st.pt || 0 } }); }
    }
    fr.sort((a, b) => b.on - a.on || a.n.localeCompare(b.n, "tr"));
    const now = Date.now(), iv = (p.iv || []).filter((x) => now - x.ts < INV_MS);
    const st = p.st || {};
    const adm = ((await this.ctx.storage.get("admin")) || []).includes(pid) ? 1 : 0;
    const T = p.tr ? await this.ctx.storage.get("T:" + p.tr) : null, nm = (q) => (T.ps.find((x) => x.pid == q) || {}).n || "?";
    const tr = T ? { id: T.id, sz: T.sz, st: T.st, own: T.own == pid ? 1 : 0, ps: T.ps.map((x) => ({ n: x.n, c: x.c, me: x.pid == pid ? 1 : 0 })), w: T.w ? nm(T.w) : "",
      rd: T.rd.map((r) => ({ lb: r.lb, ad: r.ad, tb: r.tb.map((t) => ({ r: t.r, lb: t.lb, done: t.res ? 1 : 0, me: t.ps.includes(pid) ? 1 : 0, ps: t.ps.map((q) => ({ n: nm(q), t: t.res ? t.res[q] ?? null : null, up: t.up && t.up.includes(q) ? 1 : 0 })) })) })) } : null;
    return { vk: (await this.vapid()).pub, adm, tr, me: { n: p.name, c: p.code, pv: p.pv || 0, ac: p.acc || "", tw: p.tw || 0, pn: (p.ps || []).length, st: { n: st.n || 0, w: st.w || 0, pt: st.pt || 0, g: st.g || [] } }, fr, iv };
  }
  /* ---------------- Turnuva ----------------
     4 kişilik: 2 masa × 2 kişi (+2 bot), masa birincileri finalde.  8 kişilik: 2 masa × 4 kişi, her masadan ilk 2 finale.
     Masalar normal oda (Room) olarak açılır; oyun bitince Room sonucu /tres ile buraya bildirir. Az puan kazanır. */
  async tPushAll(T) { for (const x of T.ps) await this.push(x.pid); }
  async tTables(T, groups, lb) {
    const rd = { lb, ad: T.sz == 4 ? 1 : 2, tb: [] };
    for (let k = 0; k < groups.length; k++) {
      let r; do { r = "T" + Array.from({ length: 5 }, () => FC[rnd(FC.length)]).join(""); } while (await this.ctx.storage.get("tr:" + r));
      await this.ctx.storage.put("tr:" + r, T.id);
      const tl = groups.length > 1 ? lb + " " + (k + 1) : lb, ps = groups[k];
      await this.env.ROOMS.get(this.env.ROOMS.idFromName(r)).fetch("https://in/tinit", { method: "POST", body: JSON.stringify({ tid: T.id, ps, lb: "🏆 Turnuva · " + tl, inv: ps.map((q) => { const x = T.ps.find((y) => y.pid == q); return { c: x.c, n: x.n }; }) }) });
      rd.tb.push({ r, lb: tl, ps, res: null, up: null });
    }
    T.rd.push(rd);
    for (const t of rd.tb) for (const q of t.ps) { const f = await this.prof(q); if (f) await this.notify(q, f, { t: "51 Okey Turnuvası", b: t.lb + " masan hazır, hadi otur!", r: t.r }); }
  }
  async tRes(d) {
    const T = await this.ctx.storage.get("T:" + String(d.tid || "")); if (!T || T.st == "done") return;
    const rd = T.rd[T.rd.length - 1]; let t = null;
    for (const x of rd.tb) if (!x.res && (d.res || []).length && d.res.every((y) => x.ps.includes(y.pid))) t = x;
    if (!t) return;
    t.res = {}; for (const y of d.res) t.res[y.pid] = y.t == null ? null : Math.round(+y.t) || 0;
    const ord = t.ps.filter((q) => t.res[q] != null).sort((a, b) => t.res[a] - t.res[b]); // gelmeyen/çekilen elenir
    t.up = ord.slice(0, rd.ad);
    if (rd.tb.every((x) => x.res)) {
      if (rd.tb.length > 1) { await this.ctx.storage.put("T:" + T.id, T); await this.tTables(T, [rd.tb.flatMap((x) => x.up)], "Final"); }
      else { T.st = "done"; T.w = t.up[0] || ""; if (T.w) { const f = await this.prof(T.w); if (f) { f.tw = (f.tw || 0) + 1; await this.ctx.storage.put("p:" + T.w, f); } } }
    }
    await this.ctx.storage.put("T:" + T.id, T); await this.tPushAll(T);
  }
  async push(pid) { const ss = this.socks(pid); if (!ss.length) return; const msg = JSON.stringify(await this.state(pid)); for (const o of ss) { try { o.send(msg); } catch (e) {} } }
  async pushFriends(p) { for (const c of (p && p.fr) || []) { const fp = await this.ctx.storage.get("c:" + c); if (fp) await this.push(fp); } }
  async webSocketMessage(ws, raw) {
    let m; try { m = JSON.parse(raw); } catch (e) { return; }
    try {
      const at = ws.deserializeAttachment() || {};
      if (m.a == "hi") {
        const pid = String(m.pid || "").replace(/[^a-z0-9]/gi, "").slice(0, 40); if (pid.length < 12) fail("Geçersiz kimlik.");
        ws.serializeAttachment({ pid, r: cleanRoom(m.r), v: m.v ? 1 : 0 });
        let p = await this.prof(pid);
        const nm = m.n ? cleanName(m.n) : "";
        if (!p && nm) {
          let code; do { code = Array.from({ length: 6 }, () => FC[rnd(FC.length)]).join(""); } while (await this.ctx.storage.get("c:" + code));
          p = { name: nm, code, fr: [], iv: [] };
          await this.ctx.storage.put({ ["p:" + pid]: p, ["c:" + code]: pid });
        } else if (p && nm && nm != p.name) { p.name = nm; }
        if (p) { // giriş sayacı: 30 dakikadan uzun aradan sonraki her bağlantı yeni giriş sayılır
          const now = Date.now(); p.first = p.first || now;
          if (!p.last || now - p.last > 30 * 60000) p.vis = (p.vis || 0) + 1;
          p.last = now; await this.ctx.storage.put("p:" + pid, p);
        }
        await this.push(pid); await this.pushFriends(p); return;
      }
      if (m.a == "claim") { // profil aktarma linki: yeni cihaz, linkteki tek kullanımlık anahtarla profile bağlanır
        const k = "t:" + String(m.t || "").replace(/[^A-Za-z0-9]/g, "").slice(0, 20), t = await this.ctx.storage.get(k);
        if (!t || Date.now() > t.exp) fail("Aktarma linkinin süresi dolmuş ya da kullanılmış. Eski cihazdan yeni link oluştur.");
        await this.ctx.storage.delete(k);
        const tp = await this.prof(t.pid); if (!tp) fail("Profil bulunamadı.");
        ws.send(JSON.stringify({ claim: { pid: t.pid, n: tp.name, c: tp.code } })); return;
      }
      const pid = at.pid, p = await this.prof(pid); if (!p) fail("Önce profilini oluştur.");
      if (m.a == "admc") { // yönetici linki: anahtar doğruysa bu cihazın profili yönetici olur
        if ((await sha256hex(String(m.k || "").slice(0, 64))) !== ADMIN_HASH) fail("Geçersiz anahtar.");
        const ad = (await this.ctx.storage.get("admin")) || [];
        if (!ad.includes(pid)) { ad.push(pid); await this.ctx.storage.put("admin", ad.slice(-5)); }
        await this.push(pid); return;
      }
      if (m.a == "lg") { // hangi moda girildi
        const md = String(m.m || ""); if (!MODES.includes(md)) return;
        p.md = p.md || {}; p.md[md] = (p.md[md] || 0) + 1; await this.ctx.storage.put("p:" + pid, p); return;
      }
      if (m.a == "adm") { // yalnızca yönetici: tüm oyuncuların giriş/oyun listesi
        if (!((await this.ctx.storage.get("admin")) || []).includes(pid)) fail("Yetkin yok.");
        const all = await this.ctx.storage.list({ prefix: "p:" }), out = [];
        for (const [, x] of all) { if (!x.last) continue; const st = x.st || {}; out.push({ n: x.name, c: x.code, f: x.first || 0, l: x.last || 0, v: x.vis || 0, g: st.n || 0, w: st.w || 0, md: x.md || {}, gm: x.gm || {} }); }
        out.sort((a, b) => b.l - a.l); ws.send(JSON.stringify({ adm: out })); return;
      }
      if (m.a == "tnew") { // turnuva kur (4 ya da 8 kişilik)
        if (p.tr) { const o = await this.ctx.storage.get("T:" + p.tr); if (o && o.st != "done") fail("Zaten bir turnuvadasın."); }
        const sz = m.sz == 8 ? 8 : 4; let id; do { id = Array.from({ length: 6 }, () => FC[rnd(FC.length)]).join(""); } while (await this.ctx.storage.get("T:" + id));
        const T = { id, sz, own: pid, st: "reg", ps: [{ pid, n: p.name, c: p.code }], rd: [], w: "", ts: Date.now() };
        p.tr = id; await this.ctx.storage.put({ ["T:" + id]: T, ["p:" + pid]: p }); await this.push(pid); return;
      }
      if (m.a == "tjoin") {
        const id = String(m.id || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6), T = await this.ctx.storage.get("T:" + id);
        if (!T) fail("Turnuva bulunamadı.");
        if (T.ps.some((x) => x.pid == pid)) { p.tr = id; await this.ctx.storage.put("p:" + pid, p); await this.push(pid); return; }
        if (p.tr && p.tr != id) { const o = await this.ctx.storage.get("T:" + p.tr); if (o && o.st != "done") fail("Önce diğer turnuvadan ayrıl."); }
        if (T.st != "reg") fail("Bu turnuva başladı, artık katılınamaz.");
        if (T.ps.length >= T.sz) fail("Turnuva dolu.");
        T.ps.push({ pid, n: p.name, c: p.code }); p.tr = id;
        await this.ctx.storage.put({ ["T:" + id]: T, ["p:" + pid]: p }); await this.tPushAll(T); return;
      }
      if (m.a == "tleave") {
        const T = p.tr && (await this.ctx.storage.get("T:" + p.tr)); delete p.tr; await this.ctx.storage.put("p:" + pid, p);
        if (T && T.st == "reg") {
          if (T.own == pid) { // kuran ayrılırsa turnuva iptal
            for (const x of T.ps) { if (x.pid == pid) continue; const f = await this.prof(x.pid); if (f && f.tr == T.id) { delete f.tr; await this.ctx.storage.put("p:" + x.pid, f); await this.push(x.pid); } }
            await this.ctx.storage.delete("T:" + T.id);
          } else { T.ps = T.ps.filter((x) => x.pid != pid); await this.ctx.storage.put("T:" + T.id, T); await this.tPushAll(T); }
        }
        await this.push(pid); return;
      }
      if (m.a == "tstart") {
        const T = p.tr && (await this.ctx.storage.get("T:" + p.tr)); if (!T) fail("Turnuva bulunamadı.");
        if (T.own != pid) fail("Turnuvayı kuran başlatır."); if (T.st != "reg") fail("Turnuva zaten başladı.");
        if (T.ps.length < T.sz) fail("Turnuva için " + T.sz + " kişi gerekli (" + T.ps.length + "/" + T.sz + ").");
        const ids = T.ps.map((x) => x.pid); for (let k = ids.length - 1; k > 0; k--) { const j = rnd(k + 1); [ids[k], ids[j]] = [ids[j], ids[k]]; }
        const h = ids.length / 2; T.st = "run";
        await this.tTables(T, [ids.slice(0, h), ids.slice(h)], "Yarı final");
        await this.ctx.storage.put("T:" + T.id, T); await this.tPushAll(T); return;
      }
      if (m.a == "acc") { // avatar aksesuarları: birincilik sayısıyla açılır (şapka: k kasket / f fes / t taç, g gözlük, b bıyık)
        const w = (p.st && p.st.w) || 0, v = String(m.v || ""), out = [];
        const h = (v.match(/h([kft])/) || [])[1]; if (h && w >= ACC_W[h]) out.push("h" + h);
        if (v.includes("g") && w >= ACC_W.g) out.push("g"); if (v.includes("b") && w >= ACC_W.b) out.push("b");
        p.acc = out.join(""); await this.ctx.storage.put("p:" + pid, p); await this.push(pid); await this.pushFriends(p); return;
      }
      if (m.a == "pcard") { // oyuncu kartı (masadaki biri; arkadaş olması gerekmez)
        const cc = String(m.c || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6), fp = cc && (await this.ctx.storage.get("c:" + cc)), f = fp && (await this.prof(fp));
        if (!f) fail("Oyuncu bulunamadı."); const st = f.st || {};
        ws.send(JSON.stringify({ pcard: { n: f.name, c: f.code, pv: f.pv || 0, ac: f.acc || "", tw: f.tw || 0, f: f.first || 0, fr: (p.fr || []).includes(cc) ? 1 : 0, st: { n: st.n || 0, w: st.w || 0, pt: st.pt || 0 } } })); return;
      }
      if (m.a == "tok") { // aktarma linki için tek kullanımlık, 15 dakikalık anahtar
        let t; do { t = Array.from({ length: 12 }, () => FC[rnd(FC.length)]).join(""); } while (await this.ctx.storage.get("t:" + t));
        await this.ctx.storage.put("t:" + t, { pid, exp: Date.now() + INV_MS });
        ws.send(JSON.stringify({ tok: t })); return;
      }
      if (m.a == "ph") { // profil fotoğrafı: istemci 96 piksellik JPEG gönderir, boşsa silinir
        const d = String(m.d || ""), pre = "data:image/jpeg;base64,";
        if (d && (!d.startsWith(pre) || d.length > 60000 || !/^[A-Za-z0-9+/=]+$/.test(d.slice(pre.length)))) fail("Fotoğraf yüklenemedi.");
        if (d) { await this.ctx.storage.put("f:" + pid, d.slice(pre.length)); p.pv = Date.now(); } else { await this.ctx.storage.delete("f:" + pid); p.pv = 0; }
        await this.ctx.storage.put("p:" + pid, p); await this.push(pid); await this.pushFriends(p); return;
      }
      if (m.a == "res") { // biten oyunun sonucu profile yazılır (aynı oyun iki kez sayılmaz)
        const k = String(m.k || "").slice(0, 40), I = (x, a, b) => Math.max(a, Math.min(b, Math.round(+x) || 0));
        const st = p.st || { n: 0, w: 0, pt: 0, g: [], seen: [] }; st.seen = st.seen || [];
        if (!k || st.seen.includes(k)) return;
        const rk = I(m.rk, 1, 4), pt = I(m.p, -100000, 100000);
        const gmd = MODES.includes(m.md) ? m.md : "oda"; p.gm = p.gm || {}; p.gm[gmd] = (p.gm[gmd] || 0) + 1;
        st.seen = st.seen.concat(k).slice(-60); st.n = (st.n || 0) + 1; if (rk == 1) st.w = (st.w || 0) + 1; st.pt = (st.pt || 0) + pt;
        st.g = [{ d: Date.now(), r: cleanRoom(m.r), p: pt, k: rk, c: I(m.c, 1, 4), o: String(m.o || "").replace(/[<>&"'`]/g, "").slice(0, 120) }].concat(st.g || []).slice(0, 20);
        p.st = st; await this.ctx.storage.put("p:" + pid, p); await this.push(pid); await this.pushFriends(p); return;
      }
      if (m.a == "imp") { // bu cihazda önceden tutulan skorlar bir kez profile aktarılır
        if (p.st && p.st.n) return;
        const s = m.st || {}, I = (x, a, b) => Math.max(a, Math.min(b, Math.round(+x) || 0));
        const g = (Array.isArray(s.g) ? s.g : []).slice(0, 20).map((x) => ({ d: I(x.d, 0, 9e15), r: cleanRoom(x.r), p: I(x.p, -100000, 100000), k: I(x.k, 1, 4), c: I(x.c, 1, 4), o: String(x.o || "").replace(/[<>&"'`]/g, "").slice(0, 120) }));
        p.st = { n: I(s.n, 0, 100000), w: I(s.w, 0, 100000), pt: I(s.pt, -1e9, 1e9), g, seen: (Array.isArray(s.seen) ? s.seen : []).map((x) => String(x).slice(0, 40)).slice(-60) };
        await this.ctx.storage.put("p:" + pid, p); await this.push(pid); await this.pushFriends(p); return;
      }
      if (m.a == "rm") { // hangi odada: arkadaşlar "oyunda" görür
        ws.serializeAttachment({ ...at, pid, r: cleanRoom(m.r) }); await this.pushFriends(p); return;
      }
      if (m.a == "add") {
        const c = String(m.c || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6), fp = await this.ctx.storage.get("c:" + c);
        if (!fp) fail("Bu kodla bir oyuncu bulunamadı."); if (fp == pid) fail("Bu senin kendi kodun.");
        const f = await this.prof(fp); if ((p.fr || []).length >= 100) fail("Arkadaş listen dolu.");
        if (!p.fr.includes(c)) p.fr.push(c); if (!f.fr.includes(p.code)) f.fr.push(p.code);
        await this.ctx.storage.put({ ["p:" + pid]: p, ["p:" + fp]: f });
        ws.send(JSON.stringify({ ok: f.name + " arkadaş olarak eklendi." }));
        await this.push(pid); await this.push(fp); return;
      }
      if (m.a == "del") {
        const c = String(m.c || ""), fp = await this.ctx.storage.get("c:" + c); p.fr = p.fr.filter((x) => x != c);
        const put = { ["p:" + pid]: p };
        if (fp) { const f = await this.prof(fp); if (f) { f.fr = f.fr.filter((x) => x != p.code); put["p:" + fp] = f; } }
        await this.ctx.storage.put(put); await this.push(pid); if (fp) await this.push(fp); return;
      }
      if (m.a == "inv") { // arkadaşı odaya çağır
        const c = String(m.c || ""), r = String(m.r || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
        if (!r || !p.fr.includes(c)) fail("Sadece arkadaşlarını davet edebilirsin.");
        const fp = await this.ctx.storage.get("c:" + c), f = fp && (await this.prof(fp)); if (!f) fail("Arkadaş bulunamadı.");
        const now = Date.now();
        f.iv = (f.iv || []).filter((x) => now - x.ts < INV_MS && !(x.r == r && x.c == p.code)).concat({ n: p.name, c: p.code, r, ts: now }).slice(-5);
        await this.ctx.storage.put("p:" + fp, f); await this.push(fp);
        const pn = await this.notify(fp, f, { t: "51 Okey", b: p.name + " seni masaya çağırıyor", r });
        ws.send(JSON.stringify({ ok: f.name + (pn ? " davet edildi, telefonuna bildirim gitti." : " davet edildi.") })); return;
      }
      if (m.a == "psub") { // bu cihazın bildirim aboneliği
        const s = m.s || {}; if (!pushOk(s)) fail("Bildirim aboneliği geçersiz.");
        const e = { endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth } };
        p.ps = (p.ps || []).filter((x) => x.endpoint != e.endpoint).concat(e).slice(-4);
        await this.ctx.storage.put("p:" + pid, p); await this.push(pid); await this.pushFriends(p); return;
      }
      if (m.a == "punsub") {
        p.ps = (p.ps || []).filter((x) => x.endpoint != m.e);
        await this.ctx.storage.put("p:" + pid, p); await this.push(pid); await this.pushFriends(p); return;
      }
      if (m.a == "vis") { ws.serializeAttachment({ ...at, v: m.v ? 1 : 0 }); return; }
      if (m.a == "pvq") { // masadaki oyuncuların fotoğraf sürümleri (arkadaş olmasalar da oyunda fotoğrafları görünsün)
        const out = {}, pws = {}, pac = {}; // pws: birincilik sayısı (profil çerçevesi için), pac: avatar aksesuarları
        for (const c of (Array.isArray(m.cs) ? m.cs : []).slice(0, 8)) {
          const cc = String(c || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6); if (!cc) continue;
          const fp = await this.ctx.storage.get("c:" + cc), f = fp && (await this.prof(fp)); out[cc] = (f && f.pv) || 0; pws[cc] = (f && f.st && f.st.w) || 0; pac[cc] = (f && f.acc) || "";
        }
        ws.send(JSON.stringify({ pvs: out, pws, pac })); return;
      }
      if (m.a == "ix") { // daveti kapat
        const r = String(m.r || ""); p.iv = (p.iv || []).filter((x) => x.r != r);
        await this.ctx.storage.put("p:" + pid, p); await this.push(pid); return;
      }
    } catch (e) { try { ws.send(JSON.stringify({ err: e.message })); } catch (x) {} }
  }
  async webSocketClose(ws) { const a = ws.deserializeAttachment() || {}; if (a.pid && !this.socks(a.pid).some((o) => o !== ws)) { const p = await this.prof(a.pid); try { ws.close(); } catch (e) {} await this.pushFriends(p); } }
  async webSocketError(ws) { return this.webSocketClose(ws); }
}
