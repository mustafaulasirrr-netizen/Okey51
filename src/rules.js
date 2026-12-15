// 51 Okey oyun kuralları: karıştırma, açma, işleme, cezalar, puanlama ve botlar.
// Tamamen senkron; useGame(g) ile o an işlenen odanın durumu seçilir.
/* ------------------------------------------------------------------ */
/* Oyun kuralları (tamamen senkron; G o an işlenen odanın durumu)       */
/* ------------------------------------------------------------------ */
let G = null;
export const useGame = (g) => { G = g; return g; };
const K = (t) => t % 53;
const E = (t) => { const k = K(t); return k == 52 && G.ok >= 0 ? G.ok : k; };
const J = (t) => (G.ok >= 0 ? K(t) == G.ok : K(t) == 52);
const C = (t) => (J(t) ? 4 : (E(t) / 13) | 0);
const N = (t) => (J(t) ? 0 : (E(t) % 13) + 1);
const CAT = [1000, 800, 600, 1000];
// Ev kuralları; diz/cift/say: masadaki yardımcı düğmeler (Diz, Çifte diz, açılış sayacı) herkes için görünsün mü
const DEF = { bd: 5, tl: 30, isl: 1, per10: 1, sol10: 1, lim2: 1, okal: 1, diz: 1, cift: 1, say: 1 };
const CF = () => Object.assign({}, DEF, G.cfg || {});
const fm = (v) => { const m = Math.floor(v + 1e-9), y = Math.round((v - m) * 3); return m + (y ? " yan " + y : ""); };
const nS = () => fm(Math.floor(G.tS * 3 + 1e-9) / 3 + 1 / 3);
const nP = () => Math.floor(G.tP) + 1;
const fail = (m) => { throw new Error(m); };
// Elde yazılan ek cezayı nedeniyle kaydet (skor tabelasında kişi kişi gösterilir).
const addPen = (k, c, why) => { G.pen[k] += c; (G.pl = G.pl || []).push({ k, c, w: why }); };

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
function deal(deck) { // deck: sınamalar için önceden dizilmiş taşlar (yoksa karıştırılır)
  const g = G, a = deck ? deck.slice() : [...Array(106).keys()];
  if (!deck) for (let i = 105; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  const n = g.p.length, s = (g.n - 1) % n;
  g.h = g.p.map((_, i) => a.splice(0, i == s ? 15 : 14));
  g.ind = a.pop();
  { const k = K(g.ind); g.ok = k == 52 ? -1 : ((k / 13) | 0) * 13 + ((k % 13) + 1) % 13; }
  g.pile = a; g.ds = g.p.map(() => []); g.tb = []; g.o = g.p.map(() => 0); g.os = g.p.map(() => "");
  g.pen = g.p.map(() => 0); g.pl = []; g.sahte = g.ok < 0 ? 1 : 0;
  // Renk değeri göstergeden belirlenir ve 11 el boyunca kalır: gösterge olarak ilk gelen renk 1000,
  // ikinci gelen 800, üçüncü 600, hiç gelmemiş/son renk 1000. O elin değeri göstergenin rengine göre.
  g.cats = g.cats || {};
  if (!g.sahte && g.cats[C(g.ind)] === undefined) g.cats[C(g.ind)] = CAT[Object.keys(g.cats).length];
  g.gr = Date.now() + 5000; // karıştırma animasyonu süresince ilk oyuncunun süresi işlemesin
  g.tS = 16.99; g.tP = 25.5; g.ef = -1; g.t = s; g.d = 1; g.dd = null; g.ly = 0; g.wk = {}; g.lk = null; g.tk = []; g.ph = "play";
}
// El bitince kısa ara: önce o elin sonucu, sonra toplam tablo gösterilir, ardından yeni el dağıtılır.
const ARA_SONUC = 3000, ARA_TABLO = 3000;
function next() {
  if (G.n >= 11) { G.ph = "end"; return; }
  G.ph = "ara"; const now = Date.now(); G.at = now + ARA_SONUC; G.au = G.at + ARA_TABLO;
}
function nextHand() { G.n++; deal(); }
// El sonu puanı. w: bitiren oyuncu (deste bitip kimse bitiremediyse -1).
// Açan: elde kalan taşların toplamı × el değeri / 100 (1000'lik elde ×10, 800'lükte ×8); okey 25 sayılır.
// Açmayan: elin tam değeri. Bitiren: el değerinin dörtte biri kadar eksi. Elde yenen cezalar (işlek vb.) eklenir.
function score(w, t) {
  const g = G, cat = g.sahte ? 2000 : g.n == 11 ? 1000 : g.cats[C(g.ind)] || 1000;
  // Bitiren dışında kimse açmamışsa ×2 (elden bitme de, önceden açıp tek başına bitirme de)
  const solo = w >= 0 && !g.o.some((o, k) => k != w && o), ed = solo && g.ef === w;
  const x = w < 0 ? 1 : (solo ? 2 : 1) * (g.o[w] == "p" ? 2 : 1) * (J(t) ? 2 : 1);
  const rows = g.p.map((p, k) => {
    const ex = g.pen[k]; let base = 0, left = 0;
    // Çift açanın elinde kalan taşlar 2 ile çarpılır; çiftten bitirilirse (x) herkes ayrıca ×2 yer.
    if (k != w) { left = g.h[k].reduce((s, y) => s + (J(y) ? 25 : N(y)), 0); base = (g.o[k] ? (left * cat * (g.o[k] == "p" ? 2 : 1)) / 100 : cat) * x; }
    else base = -cat / 4;
    return { n: p.name, o: g.o[k] == "p" ? 2 : g.o[k] ? 1 : 0, left, base, ex, tot: ex + base };
  });
  rows.forEach((r, k) => (g.pen[k] = r.tot));
  g.sm = { n: g.n, w: w < 0 ? null : g.p[w].name, cat, x, ed: ed ? 1 : 0, ok: w >= 0 && J(t) ? 1 : 0, rows }; // ok: okeyle bitti
  (g.hist = g.hist || []).push({ n: g.n, w, rows: rows.map((r) => r.tot), cat, x, sahte: g.sahte, ind: g.ind,
    d: rows.map((r, k) => ({ o: g.o[k] || 0, l: r.left, b: r.base, e: r.ex })), pl: (g.pl || []).slice(), ok: w >= 0 && J(t) ? 1 : 0 });
  g.p.forEach((_, k) => (g.tot[k] += g.pen[k]));
  return { cat, x };
}
function fin(w, t) {
  const g = G, { cat, x } = score(w, t);
  g.last = `El ${g.n}: ${g.p[w].name} ${g.sm.ed ? "elden " : ""}bitirdi (${cat}${x > 1 ? " ×" + x : ""})`;
  next();
}
function endDraw() {
  const g = G, { cat } = score(-1);
  g.last = `El ${g.n}: taşlar bitti, kimse bitiremedi (${cat}). Elde kalanlar ceza yazıldı.`;
  next();
}
const okPer = (p, t) => (p.t == "s" ? ev(p.a.concat(t)) : p.a.length < 4 && pv([p.a.find((x) => !J(x)), t]));
function discard(i, t) {
  const g = G, h = g.h[i];
  h.splice(h.indexOf(t), 1); g.lk = null;
  // İşlek taş: 500 ceza, taş yerde kalır ve sonraki oyuncu onu alamaz. Son taşı atıp bitiren için ceza yok.
  if (CF().isl && h.length && g.tb.some((p) => okPer(p, t))) { addPen(i, 500, "işlek taş attı"); g.lk = t; g.last = g.p[i].name + " işlek taş attı: 500 ceza. Taş yerde kalır, alınamaz."; }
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
  // Elden bitme: açmamış oyuncu atacağı tek taş dışında elinin hepsini per yapıyorsa açılış barajı aranmaz
  const full = !op && h.length - tiles.length == 1;
  if (ty == "s") {
    const es = pers.map(ev);
    if (es.some((e) => !e)) fail("Geçersiz per: " + pers[es.findIndex((e) => !e)].map((t) => (J(t) ? "okey" : N(t))).join("-") + ".");
    const v = es.reduce((s, e) => s + e.v, 0);
    if (!op) {
      if (!full && v < g.tS + 1e-6) fail(`Düz açılış en az ${nS()}, seninki ${fm(v)}.`);
      if (v > g.tS) { g.tS = v; g.tP = Math.max(g.tP, 1.5 * v); }
      g.os[i] = fm(v) + " düz" + (full ? " · elden bitiyor" : "");
    }
  } else {
    if (prs.some((x) => !pv(x))) fail("Geçersiz çift var.");
    const S = [...new Set(prs.map(pv))].reduce((s, x) => s + x, 0);
    if (!op) {
      if (!full && S <= g.tP) fail(`Çift açılış en az ${nP()}, seninki ${S}.`);
      if (S > g.tP) { g.tP = S; g.tS = Math.max(g.tS, (S * 2) / 3); }
      g.os[i] = S + " çift" + (full ? " · elden bitiyor" : "");
    }
  }
  if (!op && g.dd != null && CF().sol10) {
    const q = (i + g.p.length - 1) % g.p.length, c = (J(g.dd) ? 25 : N(g.dd)) * 10;
    addPen(q, c, g.p[i].name + " aldığı taşla açtı"); g.last = g.p[q].name + " için " + c + " ceza yazıldı (açmadan alınan taş).";
  }
  stg.forEach((a) => {
    const p = { o: i, t: ty, a };
    if (ty == "s" && a.some(J)) { const k = a.findIndex((x) => !J(x)), r = runInfo(a); if (r && k >= 0) { const s = N(a[k]) - k; if (s >= r.lo && s <= r.hi && a.every((x, j) => J(x) || N(x) == s + j)) p.s = s; } }
    g.tb.push(p);
  });
  g.h[i] = h.filter((t) => !tiles.includes(t)); g.o[i] = ty; g.ly = 1;
  if (full) g.ef = i; // elden bitiyor
}
// Sıralı (düz seri) perin başladığı sayı: oyuncunun seçtiği yer (p.s) geçerliyse o, yoksa en değerli dizilim
function runInfo(a) {
  const rs = a.filter((t) => !J(t)); if (!rs.length) return null;
  const nn = new Set(rs.map(N)), cc = new Set(rs.map(C));
  if (!(cc.size == 1 && nn.size == rs.length) || (nn.size == 1 && a.length <= 4 && rs.length == 1)) return null;
  const v = rs.map(N), n = a.length; return { n, lo: Math.max(1, Math.max(...v) - n + 1), hi: Math.min(Math.min(...v), 14 - n), v };
}
function runS(p, a = p.a) {
  const r = runInfo(a); if (!r || r.lo > r.hi) return null;
  if (p.s >= r.lo && p.s <= r.hi) return p.s;
  let bs = r.lo, bv = -1;
  for (let s = r.lo; s <= r.hi; s++) { const x = mk(Array.from({ length: r.n }, (_, i) => s + i)); if (x.v > bv) { bv = x.v; bs = s; } }
  return bs;
}
function wsl(p) {
  const ws = p.a.filter(J), rs = p.a.filter((t) => !J(t));
  if (!ws.length || !rs.length) return [];
  if (p.t == "p") return ws.map((w) => ({ w, n: N(rs[0]), cs: [C(rs[0])] }));
  const nn = new Set(rs.map(N)), cc = new Set(rs.map(C));
  if (nn.size == 1 && cc.size == rs.length && p.a.length <= 4) return ws.map((w) => ({ w, n: [...nn][0], cs: [0, 1, 2, 3].filter((c) => !cc.has(c)) }));
  if (cc.size == 1 && nn.size == rs.length) {
    const v = rs.map(N), n = p.a.length, bs = runS(p);
    const ms = Array.from({ length: n }, (_, i) => bs + i).filter((x) => !v.includes(x));
    return ws.map((w, k) => ({ w, n: ms[k], cs: [C(rs[0])] }));
  }
  return [];
}
function work(i, k, t, side) {
  const g = G, p = g.tb[k];
  if (!p) fail("Per bulunamadı.");
  if (!g.o[i]) fail("Taş işlemek için önce açmalısın.");
  if (g.h[i].length < 2) fail("Atmak için en az 1 taş kalmalı.");
  if (!okPer(p, t)) fail("Bu taş buraya işlenmez.");
  const wc = (g.wk || {})[k] || 0;
  if (CF().lim2 && wc >= 2) fail("Bir pere bir turda en fazla 2 taş işlenebilir, fazlası sonraki tura kalsın.");
  (g.wk = g.wk || {})[k] = wc + 1;
  // Okey (ya da taş) perin hangi ucuna gidiyor: dokunulan uca. Okeyin cezası yerine geçtiği sayı kadardır.
  let jv = 0;
  const s0 = p.t == "s" ? runS(p) : null, n0 = p.a.length;
  if (s0 != null) {
    const r1 = runInfo(p.a.concat(t)), ok = (s) => r1 && s >= r1.lo && s <= r1.hi;
    let s1;
    if (J(t)) s1 = side == "l" ? (ok(s0 - 1) ? s0 - 1 : s0) : side == "r" ? (ok(s0) ? s0 : s0 - 1) : runS({}, p.a.concat(t));
    else s1 = N(t) == s0 - 1 ? s0 - 1 : ok(s0) ? s0 : s0 - 1;
    if (!ok(s1)) s1 = runS({}, p.a.concat(t));
    p.s = s1;
    if (J(t)) jv = s1 < s0 ? s1 : s1 + n0; // sola eklendiyse baştaki, sağa eklendiyse sondaki sayı
  } else if (J(t)) { const rs = p.a.filter((x) => !J(x)); jv = rs.length ? N(rs[0]) : 25; } // aynı sayılı per ya da çift
  // Kendi perine işlemek cezasız. Başkasının perine işlenen her taş için per sahibine taş × 10 yazılır;
  // aynı turda aynı pere işlenen taşlar tek kalemde toplanır (5 ve 6 işlenirse (5+6) × 10 = 110).
  if (p.o == i) g.last = g.p[i].name + " kendi perine taş işledi (ceza yok).";
  else if (CF().per10) {
    const v = J(t) ? jv || 25 : N(t), key = "p" + k, pl = (g.pl = g.pl || []);
    let e = g.wk[key] != null ? pl[g.wk[key]] : null;
    if (e) { e.c += v * 10; e.v.push(v); g.pen[p.o] += v * 10; }
    else { addPen(p.o, v * 10, ""); e = pl[pl.length - 1]; e.v = [v]; g.wk[key] = pl.length - 1; }
    e.w = "perine " + g.p[i].name + " " + e.v.length + " taş işledi (" + e.v.join("+") + ")";
    g.last = g.p[p.o].name + " için " + e.c + " ceza yazıldı: perine " + e.v.length + " taş işlendi (" + e.v.join(" + ") + ") × 10.";
  }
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
  const c = sl.n * 10; if (p.o != i) addPen(p.o, c, "perinden " + g.p[i].name + " okey aldı");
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
/* ------------------------------------------------------------------ */
/* Bot: gerçek oyuncu gibi oynar                                         */
/*  - Eldeki taşlardan (okeyler dahil) en iyi per dizilimini arar.       */
/*  - Açabiliyorsa açar (düz ya da çift), açtıktan sonra yeni per koyar, */
/*    masadaki perlere taş işler, perdeki okeyi alır.                    */
/*  - Soldan gelen taşı ancak hemen kullanabiliyorsa alır.               */
/*  - Atacağı taşı, elin geri kalanını en az bozacak şekilde seçer;      */
/*    işlek taş atmaz, okeyi atmaz, ölü (eşi yerde görünen) taşları önce */
/*    atar.                                                              */
/* ------------------------------------------------------------------ */
const ord = (a, b) => C(a) - C(b) || N(a) - N(b) || a - b;
// Eli perlere böl: by "v" açılış değerini, "n" perlere giren taş sayısını en çoğa çıkarır.
function bestSplit(h, by) {
  const js = h.filter(J), rs = h.filter((t) => !J(t)).sort(ord), n = rs.length, full = (1 << n) - 1, memo = new Map();
  const better = (x, y) => (by == "v" ? x.v - y.v || x.c - y.c : x.c - y.c || x.v - y.v) > 0;
  const go = (mask, jl) => {
    if (mask == full) return { c: 0, v: 0, m: [], jl };
    const key = mask * 3 + jl; if (memo.has(key)) return memo.get(key);
    let i = 0; while (mask & (1 << i)) i++;
    const r = rs[i], c = C(r), x = N(r), bi = 1 << i;
    let best = go(mask | bi, jl);
    const tryM = (tiles, used, jn) => {
      const e = ev(tiles); if (!e) return;
      const sub = go(mask | used, jl - jn), cand = { c: sub.c + tiles.length, v: sub.v + e.v, m: [tiles, ...sub.m], jl: sub.jl };
      if (better(cand, best)) best = cand;
    };
    // Düz: r rengin o anki en küçük taşı; altına sadece okey gelebilir.
    for (let s = Math.max(1, x - jl); s <= x; s++) {
      let jn = x - s, used = bi; const tiles = [];
      for (let k = 0; k < jn; k++) tiles.push(js[k]);
      tiles.push(r);
      if (tiles.length >= 3) tryM(tiles.slice(), used, jn);
      for (let p = x + 1; p <= 13; p++) {
        let f = -1;
        for (let k = i + 1; k < n; k++) if (!(mask & (1 << k)) && !(used & (1 << k)) && C(rs[k]) == c && N(rs[k]) == p) { f = k; break; }
        if (f >= 0) { used |= 1 << f; tiles.push(rs[f]); }
        else if (jn < jl) { tiles.push(js[jn]); jn++; }
        else break;
        if (tiles.length >= 3) tryM(tiles.slice(), used, jn);
      }
    }
    // Çiftli olmayan per (aynı sayı, farklı renk): 3 ya da 4 taş.
    const oth = [];
    for (let k = i + 1; k < n; k++) if (!(mask & (1 << k)) && N(rs[k]) == x && C(rs[k]) != c && !oth.some((o) => C(rs[o]) == C(rs[k]))) oth.push(k);
    for (let sm = 0; sm < 1 << oth.length; sm++) {
      const pick = oth.filter((_, q) => sm & (1 << q)), base = 1 + pick.length;
      for (let jn = 0; jn <= jl; jn++) {
        const L = base + jn; if (L < 3 || L > 4) continue;
        let used = bi; pick.forEach((k) => (used |= 1 << k));
        tryM([r, ...pick.map((k) => rs[k]), ...js.slice(0, jn)], used, jn);
      }
    }
    memo.set(key, best); return best;
  };
  const res = go(0, js.length);
  // Okeyler en sondan verildiği için kullanılanlar js'in başından, kalanlar sonundan gelir; perlerde doğru taşları göster.
  let ji = 0; const m = res.m.map((t) => t.map((x) => (J(x) ? js[ji++] : x)));
  return { c: res.c, v: res.v, m, left: h.filter((t) => !m.some((q) => q.includes(t))) };
}
// Okeyleri idareli kullan: elde yalnızca ilk k okey kalsın (diğerleri hesaba katılmaz).
const keepJ = (h, k) => { let n = 0; return h.filter((t) => !J(t) || n++ < k); };
const realC = (sp) => sp.m.flat().filter((t) => !J(t)).length;
// Çiftler: aynı renk ve sayıdaki iki taş; okey, en yüksek tek taşla çift olur.
function pairSplit(h) {
  const js = h.filter(J), by = new Map(), prs = [], singles = [];
  h.filter((t) => !J(t)).forEach((t) => { const k = E(t); if (!by.has(k)) by.set(k, []); by.get(k).push(t); });
  by.forEach((a) => { if (a.length >= 2) prs.push([a[0], a[1]]); a.slice(a.length >= 2 ? 2 : 0).forEach((t) => singles.push(t)); });
  singles.sort((a, b) => N(b) - N(a));
  const sl = singles.slice();
  js.forEach((w) => { if (sl.length) prs.push([sl.shift(), w]); });
  const S = [...new Set(prs.map(pv))].reduce((s, x) => s + x, 0);
  return { prs, S, singles: sl, nat: prs.filter((p) => !p.some(J)).length };
}
// Yerde ya da masada görünen taşlar (eşi görünen tek taş "ölü"dür, çift olamaz).
function seen() {
  const s = new Map(), add = (t) => s.set(E(t), (s.get(E(t)) || 0) + 1);
  G.ds.forEach((d) => d.forEach(add)); G.tb.forEach((p) => p.a.forEach((t) => !J(t) && add(t)));
  return s;
}
const isIslek = (t) => G.tb.some((p) => okPer(p, t));
// Kalan elin "potansiyeli": perlere girmeyen taşların birbirine ne kadar yakın olduğu.
// Bir taştan kaç tane daha gelebilir (iki kopyadan yerde/masada/elde görünmeyenler).
const live = (c, n, sn, own) => (n < 1 || n > 13 ? 0 : Math.max(0, 2 - (sn.get(c * 13 + n - 1) || 0) - (own.get(c * 13 + n - 1) || 0)));
function potential(left, sn, own) {
  let p = 0;
  for (let a = 0; a < left.length; a++) for (let b = a + 1; b < left.length; b++) {
    const x = left[a], y = left[b];
    if (J(x) || J(y)) continue;
    const dn = Math.abs(N(x) - N(y)), lo = Math.min(N(x), N(y)), c = C(x);
    if (c == C(y) && dn == 1) p += 0.4 + 0.65 * (live(c, lo - 1, sn, own) + live(c, lo + 2, sn, own));
    else if (c == C(y) && dn == 2) p += 0.3 + 0.8 * live(c, lo + 1, sn, own);
    else if (c != C(y) && dn == 0) p += 0.4 + 0.45 * [0, 1, 2, 3].filter((k) => k != c && k != C(y)).reduce((s, k) => s + live(k, lo, sn, own), 0);
  }
  return p;
}
// Savunma: sağdaki oyuncu (atığımızı alabilecek kişi) bu taşı ne kadar işine yarar?
function danger(i, t) {
  const g = G, nx = (i + 1) % g.p.length; let d = 0;
  (g.tk || []).forEach((e) => {
    if (e.k != nx || J(e.t)) return;
    const dn = Math.abs(N(e.t) - N(t));
    if (C(e.t) == C(t) && dn > 0 && dn <= 2) d += 3 - dn;
    else if (C(e.t) != C(t) && dn == 0) d += 2;
  });
  (g.ds[nx] || []).forEach((x) => { if (!J(x) && E(x) == E(t)) d -= 1; else if (!J(x) && C(x) == C(t) && Math.abs(N(x) - N(t)) == 1) d -= 0.5; });
  return d * (g.o[nx] ? 2 : 1);
}
// Açmış bir rakibin elinde az taş kaldı: el her an bitebilir.
const hotFor = (i) => G.p.some((_, k) => k != i && G.o[k] && G.h[k].length <= 4);
function wantPairs(i) {
  const g = G, o = g.o[i];
  if (o) return o == "p";
  const h = g.h[i], ps = pairSplit(h);
  if (ps.nat + h.filter(J).length < 5) return false;
  return ps.prs.length * 2 >= bestSplit(h, "n").c + 3;
}
// Atılacak taşı seç (kim oynarsa oynasın: bot, süresi dolan ya da bağlantısı kopan oyuncu).
function pickDiscard(i) {
  const g = G, h = g.h[i], o = g.o[i], sn = seen(), pairs = wantPairs(i), own = new Map();
  h.forEach((t) => !J(t) && own.set(E(t), (own.get(E(t)) || 0) + 1));
  const cands = [...new Map(h.filter((t) => !J(t) && t !== g.dd).map((t) => [E(t), t])).values()];
  if (!cands.length) return h.find((t) => t !== g.dd) ?? h[0];
  let best = null, bs = -Infinity;
  for (const t of cands) {
    const rest = h.slice(); rest.splice(rest.indexOf(t), 1);
    let sc;
    if (pairs) {
      const ps = pairSplit(rest);
      sc = ps.prs.length * 40 + ps.S * (o ? 0 : 0.5) - (sn.get(E(t)) ? 0 : 3) - ps.singles.reduce((s, x) => s + (sn.get(E(x)) ? 2 : 0), 0) - (o ? ps.singles.reduce((s, x) => s + N(x), 0) * 0.2 : 0);
    } else {
      const sp = bestSplit(rest, o ? "n" : "v");
      const hot = hotFor(i);
      sc = o ? sp.c * 30 + potential(sp.left, sn, own) * (hot ? 1.5 : 4) - sp.left.reduce((s, x) => s + (J(x) ? 0 : N(x)), 0) * (hot ? 2.5 : 0.4)
        : Math.min(sp.v, g.tS + 4) * 5 + sp.c * 1 + potential(sp.left, sn, own) * 1 + N(t) * -0.05;
    }
    sc -= danger(i, t) * 2;
    if (CF().isl && isIslek(t)) sc -= 10000; // işlek atmak 500 ceza
    if (sc > bs) { bs = sc; best = t; }
  }
  return best;
}
function worst(i) { return pickDiscard(i); }
// Açılmamış elde: şu taşlarla açılabilir mi? Açılacak perleri döndür.
function openPlan(i, h) {
  const g = G;
  // Elden bitebiliyorsa (atılacak bir taş dışında hepsi per) baraj önemsiz
  { let n = bestSplit(h, "n");
    if (n.c >= h.length) for (const t of new Set(h.filter((x) => !J(x)))) { const q = bestSplit(h.filter((x) => x !== t), "n"); if (q.c == h.length - 1) { n = q; break; } }
    if (n.c == h.length - 1 && n.m.length) return n.m; }
  { const ps = pairSplit(h); if (ps.prs.length && ps.prs.length * 2 == h.length - 1) return ps.prs; }
  if (wantPairs(i)) {
    const ps = pairSplit(h); if (ps.S > g.tP && h.length - ps.prs.length * 2 >= 1) return ps.prs;
    return null;
  }
  // Okey başına 6 puan "elde tutma değeri": yüksek açılış rakibin barajını yükseltir, ama okey yalnızca gerçekten değer katıyorsa harcanır.
  const nj = h.filter(J).length; let pick = null, pv_ = -Infinity;
  for (let k = 0; k <= nj; k++) {
    const hk = keepJ(h, k); let sp = bestSplit(hk, "v");
    if (sp.c >= h.length) { // hepsi pere giriyor: atmak için bir taş ayır (en düşük değer kaybıyla)
      let b = null;
      for (const t of new Set(hk.filter((x) => !J(x)))) { const r = hk.filter((x) => x !== t), q = bestSplit(r, "v"); if (q.c < h.length && (!b || q.v > b.v)) b = q; }
      if (!b) continue; sp = b;
    }
    if (!sp.m.length || sp.v <= g.tS + 1e-6) continue;
    const used = sp.m.flat().filter(J).length, sc = sp.v - used * 6;
    if (sc > pv_) { pv_ = sc; pick = sp.m; }
  }
  if (pick) return pick;
  const ps = pairSplit(h); // düz yetmiyorsa çiftle açmayı dene
  if (ps.prs.length >= 5 && ps.S > g.tP && h.length - ps.prs.length * 2 >= 1) return ps.prs;
  return null;
}
// Açmış elde: koyulabilecek yeni perler.
function layPlan(i, h) {
  const g = G;
  if (g.o[i] == "p") { const ps = pairSplit(h).prs.filter((p) => !p.some(J) || h.length <= 4); return ps.slice(0, Math.max(0, Math.floor((h.length - 1) / 2))); }
  // Rakip bitmek üzereyse okey elde 25 sayılır: ne kadar çok taş inerse o kadar iyi.
  if (hotFor(i)) { let m = bestSplit(h, "n").m; while (m.length && h.length - m.flat().length < 1) m = m.slice(0, -1); return m; }
  // Okey ancak en az 2 gerçek taşla yeni bir per kuruyorsa kullanılır (4. taş yapmak boşa harcamaktır).
  let sp = bestSplit(keepJ(h, 0), "n");
  for (let k = 1, nj = h.filter(J).length; k <= nj; k++) { const q = bestSplit(keepJ(h, k), "n"); if (realC(q) - realC(sp) >= 2 * (k - sp.m.flat().filter(J).length)) sp = q; }
  let m = sp.m;
  while (m.length && h.length - m.flat().length < 1) m = m.slice(0, -1);
  return m;
}
function shouldTake(i) {
  const g = G, q = (i + g.p.length - 1) % g.p.length, top = g.ds[q].at(-1), h = g.h[i];
  if (top == null || (g.lk != null && top === g.lk)) return false;
  const h2 = h.concat(top);
  if (!g.o[i]) {
    if (openPlan(i, h)) return false; // zaten açabiliyor: desteden çeksin
    const pl = openPlan(i, h2); return !!(pl && pl.flat().includes(top));
  }
  if (g.tb.some((p) => okPer(p, top)) && h2.length >= 3) return true;
  return layPlan(i, h2).flat().includes(top);
}
function botMove(i) {
  const g = G, q = (i + g.p.length - 1) % g.p.length;
  if (!g.d) {
    if (shouldTake(i)) { g.dd = g.ds[q].pop(); g.h[i].push(g.dd); g.ly = 0; (g.tk = g.tk || []).push({ k: i, t: g.dd }); }
    else { if (!g.pile.length) return endDraw(); g.h[i].push(g.pile.pop()); g.dd = null; }
    g.d = 1;
  }
  const tryDo = (f) => { try { f(); return true; } catch (e) { return false; } };
  // Açma
  if (!g.o[i]) { const pl = openPlan(i, g.h[i]); if (pl) tryDo(() => doOpen(i, pl)); }
  if (g.o[i]) {
    // Perdeki okeyi al (yeni per kurmak için işe yarar)
    if (CF().okal) for (let k = 0; k < g.tb.length; k++) for (const t of [...g.h[i]]) {
      if (J(t)) continue;
      const sl = wsl(g.tb[k]).find((s) => N(t) == s.n && s.cs.includes(C(t)));
      if (sl) { tryDo(() => swapW(i, k, t)); break; }
    }
    // Yeni perler
    const lp = layPlan(i, g.h[i]); if (lp.length) tryDo(() => doOpen(i, lp));
    // Masadaki perlere işle (başkasının perine işlemek ona ceza yazdırır; önce onlar)
    let moved = true;
    while (moved && g.h[i].length > 1) {
      moved = false;
      const ts = g.h[i].filter((t) => !J(t) || (hotFor(i) && g.h[i].length > 2)); // okey elde kalsın (okeyle bitmek iki kat yazdırır); rakip bitmek üzereyse okey de işlenir
      for (const t of ts) {
        if (g.h[i].length < 2) break;
        const ks = g.tb.map((p, k) => k).filter((k) => okPer(g.tb[k], t) && (!CF().lim2 || ((g.wk || {})[k] || 0) < 2)).sort((a, b) => (g.tb[a].o == i) - (g.tb[b].o == i));
        if (ks.length && tryDo(() => work(i, ks[0], t))) moved = true;
      }
    }
  }
  // Soldan alınan taş kullanılamadıysa geri bırak, desteden çek
  if (g.dd != null && g.h[i].includes(g.dd)) {
    g.h[i].splice(g.h[i].indexOf(g.dd), 1); g.ds[q].push(g.dd); g.dd = null;
    if (!g.pile.length) return endDraw(); g.h[i].push(g.pile.pop());
  }
  if (g.h[i].length == 1) return discard(i, g.h[i][0]);
  discard(i, pickDiscard(i));
}
// Alıştırma ipucu: botun aklıyla oyuncuya ne yapması gerektiğini söyler (oyunu değiştirmez).
function hintFor(i) {
  const g = G, h = g.h[i], q = (i + g.p.length - 1) % g.p.length, out = {};
  if (!g.d) { out.tk = shouldTake(i) ? g.ds[q].at(-1) : null; return out; }
  try {
    if (!g.o[i]) { const pl = openPlan(i, h); if (pl && (g.dd == null || g.ly || pl.some((m) => m.includes(g.dd)))) out.op = pl; }
    else {
      const lp = layPlan(i, h); if (lp.length) out.lp = lp;
      const w = []; for (const t of h) { if (J(t)) continue; const k = g.tb.findIndex((p) => okPer(p, t)); if (k >= 0 && h.length - w.length > 2) w.push([t, k]); }
      if (w.length) out.wk = w.slice(0, 4);
    }
  } catch (e) {}
  const used = (out.op || out.lp || []).flat().concat((out.wk || []).map((x) => x[0]));
  if (g.dd != null && !g.ly && !used.includes(g.dd)) out.ub = 1; // soldan aldığın taşı kullanamıyorsan geri bırak
  if (h.length > 1) out.ds = pickDiscard(i);
  return out;
}
function autoMove(i) {
  const g = G, p = g.p[i], h = g.h[i];
  p.to = (p.to || 0) + 1; if (p.to >= 2) p.away = 1;
  if (g.d && g.dd != null && !g.ly && h.includes(g.dd)) {
    const q = (i + g.p.length - 1) % g.p.length; h.splice(h.indexOf(g.dd), 1); g.ds[q].push(g.dd); g.d = 0; g.dd = null;
  }
  if (!g.d) { if (!g.pile.length) return endDraw(); h.push(g.pile.pop()); g.d = 1; }
  g.last = p.name + " için süre doldu, otomatik taş atıldı." + (p.away ? " Dönene kadar bot oynuyor." : "");
  discard(i, pickDiscard(i));
}

export { K, E, J, C, N, CAT, DEF, CF, fail, ev, pv, rnd, deal, next, nextHand, ARA_SONUC, ARA_TABLO, fin, endDraw, okPer, discard, doOpen, wsl, work, swapW, melds, worst, bestSplit, pairSplit, pickDiscard, botMove, autoMove, hintFor };
