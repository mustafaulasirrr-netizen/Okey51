import { test } from "node:test";
import assert from "node:assert/strict";
import { makeRoom, makeUsers } from "./helpers.mjs";
const bu = (b) => Buffer.from(b).toString("base64url"), ub = (s) => new Uint8Array(Buffer.from(s, "base64url"));

test("profil oluşur, arkadaş kodla karşılıklı eklenir, çevrimiçi görünür", async () => {
  const { open, send, last, close } = makeUsers();
  const a = await open("pidaaaaaaaaaaaa1", "Ali"), b = await open("pidbbbbbbbbbbbb1", "Veli");
  const ca = last(a).me.c, cb = last(b).me.c;
  assert.match(ca, /^[A-Z0-9]{6}$/); assert.notEqual(ca, cb);
  assert.match(await send(a, { a: "add", c: ca }), /kendi kodun/);
  assert.match(await send(a, { a: "add", c: "ZZZZZZ" }), /bulunamadı/);
  assert.equal(await send(a, { a: "add", c: cb.toLowerCase() }), undefined);
  assert.deepEqual(last(a).fr, [{ c: cb, n: "Veli", on: 1, pl: 0, pv: 0, pn: 0, ac: "", s: { n: 0, w: 0, pt: 0 } }]);
  assert.deepEqual(last(b).fr, [{ c: ca, n: "Ali", on: 1, pl: 0, pv: 0, pn: 0, ac: "", s: { n: 0, w: 0, pt: 0 } }], "karşı taraf da listede görür");
  await close(b);
  assert.equal(last(a).fr[0].on, 0, "çıkınca çevrimdışı görünür");
  const b2 = await open("pidbbbbbbbbbbbb1", "Veli");
  assert.equal(last(b2).me.c, cb, "aynı cihaz aynı kodu alır");
  assert.equal(await send(a, { a: "del", c: cb }), undefined);
  assert.deepEqual(last(a).fr, []); assert.deepEqual(last(b2).fr, []);
});

test("sadece arkadaş davet edilir, davet anında gider ve kapatılabilir", async () => {
  const { open, send, last } = makeUsers();
  const a = await open("pidaaaaaaaaaaaa1", "Ali"), b = await open("pidbbbbbbbbbbbb1", "Veli");
  const cb = last(b).me.c;
  assert.match(await send(a, { a: "inv", c: cb, r: "K7M2Q" }), /arkadaşlarını/);
  await send(a, { a: "add", c: cb });
  b.out.length = 0;
  assert.equal(await send(a, { a: "inv", c: cb, r: "K7M2Q" }), undefined);
  assert.deepEqual(last(b).iv.map((x) => [x.n, x.r]), [["Ali", "K7M2Q"]]);
  await send(b, { a: "ix", r: "K7M2Q" });
  assert.deepEqual(last(b).iv, []);
});

test("davet edilenler gelmeden oyun başlamaz, gelince başlar", async () => {
  const { room, connect, send } = await makeRoom();
  const a = await connect("pidaaaaaaaa1", "Ali", "AAAAAA");
  await send(a, { a: "winv", c: "BBBBBB", n: "Veli" });
  await send(a, { a: "winv", c: "CCCCCC", n: "Can" });
  assert.match(await send(a, { a: "start" }), /Veli, Can/);
  await connect("pidbbbbbbbb1", "Veli", "BBBBBB");
  assert.match(await send(a, { a: "start" }), /Can/);
  await send(a, { a: "winx", c: "CCCCCC" });
  assert.equal(await send(a, { a: "start" }), undefined);
  assert.equal(room.g.ph, "play");
});

test("oda sahibi isterse beklemeden başlatır", async () => {
  const { room, connect, send } = await makeRoom();
  const a = await connect("pidaaaaaaaa1", "Ali");
  await send(a, { a: "winv", c: "BBBBBB", n: "Veli" });
  assert.equal(await send(a, { a: "start", force: 1 }), undefined);
  assert.equal(room.g.ph, "play");
});

test("profil fotoğrafı arkadaşlara sürümüyle görünür, silinebilir", async () => {
  const { users, open, send, last } = makeUsers();
  const a = await open("pidaaaaaaaaaaaa1", "Ali"), b = await open("pidbbbbbbbbbbbb1", "Veli");
  await send(a, { a: "add", c: last(b).me.c });
  assert.match(await send(a, { a: "ph", d: "data:image/png;base64,AAAA" }), /yüklenemedi/);
  assert.equal(await send(a, { a: "ph", d: "data:image/jpeg;base64,/9j/AAAA" }), undefined);
  const pv = last(a).me.pv; assert.ok(pv > 0);
  assert.equal(last(b).fr[0].pv, pv, "arkadaş da yeni sürümü görür");
  const r = await users.fetch(new Request("http://x/uph?c=" + last(a).me.c));
  assert.equal(r.status, 200); assert.equal(r.headers.get("content-type"), "image/jpeg");
  await send(a, { a: "ph", d: "" });
  assert.equal(last(a).me.pv, 0);
  assert.equal((await users.fetch(new Request("http://x/uph?c=" + last(a).me.c))).status, 404);
});

test("arkadaş bir odadaysa oyunda görünür", async () => {
  const { open, send, last } = makeUsers();
  const a = await open("pidaaaaaaaaaaaa1", "Ali"), b = await open("pidbbbbbbbbbbbb1", "Veli");
  await send(a, { a: "add", c: last(b).me.c });
  await send(b, { a: "rm", r: "k7m2q" });
  assert.equal(last(a).fr[0].pl, 1);
  await send(b, { a: "rm", r: "" });
  assert.equal(last(a).fr[0].pl, 0);
});

test("profil aktarma linki tek kullanımlık", async () => {
  const { open, send, last } = makeUsers();
  const a = await open("pidaaaaaaaaaaaa1", "Ali"), ca = last(a).me.c;
  await send(a, { a: "tok" }); const t = a.out.find((m) => m.tok).tok;
  const n = await open("pidnnnnnnnnnnnn1", "");
  assert.equal(await send(n, { a: "claim", t }), undefined);
  assert.deepEqual(n.out.find((m) => m.claim), { claim: { pid: "pidaaaaaaaaaaaa1", n: "Ali", c: ca } });
  assert.match(await send(n, { a: "claim", t }), /süresi dolmuş/);
});

test("oyun sonuçları profile yazılır, iki kez sayılmaz, arkadaş görür", async () => {
  const { open, send, last } = makeUsers();
  const a = await open("pidaaaaaaaaaaaa1", "Ali"), b = await open("pidbbbbbbbbbbbb1", "Veli");
  await send(a, { a: "add", c: last(b).me.c });
  await send(a, { a: "imp", st: { n: 3, w: 1, pt: 900, g: [] } });
  await send(a, { a: "res", k: "R1:1:11", p: 120, rk: 1, c: 4, r: "R1", o: "Ali 120" });
  const st = last(a).me.st;
  await send(a, { a: "res", k: "R1:1:11", p: 120, rk: 1, c: 4, r: "R1", o: "Ali 120" });
  assert.equal(last(a), undefined, "aynı oyun tekrar sayılmaz"); assert.deepEqual([st.n, st.w, st.pt, st.g.length], [4, 2, 1020, 1]);
  assert.deepEqual(last(b).fr[0].s, { n: 4, w: 2, pt: 1020 });
  await send(a, { a: "imp", st: { n: 50 } }); assert.equal(last(a), undefined, "aktarım bir kez");
});

test("davet, uygulaması açık olmayan arkadaşın telefonuna şifreli bildirim olarak gider", async () => {
  const { open, send, last, store } = makeUsers();
  const a = await open("pidaaaaaaaaaaaa1", "Ali"), b = await open("pidbbbbbbbbbbbb1", "Veli");
  const cb = last(b).me.c; await send(a, { a: "add", c: cb });
  const vk = last(a).vk; assert.equal(ub(vk).length, 65, "herkese açık VAPID anahtarı");
  // Veli'nin telefonundaki tarayıcı aboneliği
  const kp = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const ua = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey)), auth = crypto.getRandomValues(new Uint8Array(16));
  assert.match(await send(b, { a: "psub", s: { endpoint: "https://evil.example.com/x", keys: { p256dh: bu(ua), auth: bu(auth) } } }), /geçersiz/);
  const ep = "https://fcm.googleapis.com/fcm/send/abc";
  assert.equal(await send(b, { a: "psub", s: { endpoint: ep, keys: { p256dh: bu(ua), auth: bu(auth) } } }), undefined);
  assert.equal(last(a).fr[0].pn, 1, "arkadaş bildirim açık görünür");
  const calls = []; const of = globalThis.fetch;
  globalThis.fetch = async (u, o) => { calls.push({ u, o }); return new Response("", { status: 201 }); };
  try {
    await send(b, { a: "vis", v: 1 });
    await send(a, { a: "inv", c: cb, r: "K7M2Q" });
    assert.equal(calls.length, 0, "uygulama ekrandayken bildirim gitmez");
    await send(b, { a: "vis", v: 0 });
    await send(a, { a: "inv", c: cb, r: "K7M2Q" });
    assert.equal(calls.length, 1); assert.match(a.out.find((m) => m.ok).ok, /bildirim/);
    const { u, o } = calls[0];
    assert.equal(u, ep); assert.equal(o.headers["content-encoding"], "aes128gcm");
    // VAPID imzası doğru mu
    const [, t, k] = o.headers.authorization.match(/^vapid t=([^,]+), k=(.+)$/);
    assert.equal(k, vk);
    const [h, p, sig] = t.split("."), pk = await crypto.subtle.importKey("raw", ub(vk), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    assert.ok(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, pk, ub(sig), new TextEncoder().encode(h + "." + p)));
    assert.equal(JSON.parse(new TextDecoder().decode(ub(p))).aud, "https://fcm.googleapis.com");
    // Telefon tarafı gibi çöz (RFC 8291)
    const body = new Uint8Array(o.body), salt = body.slice(0, 16), as = body.slice(21, 86), ct = body.slice(86);
    assert.equal(body[20], 65);
    const asK = await crypto.subtle.importKey("raw", as, { name: "ECDH", namedCurve: "P-256" }, false, []);
    const sec = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: asK }, kp.privateKey, 256));
    const hk = async (s, i, info, n) => new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: s, info }, await crypto.subtle.importKey("raw", i, "HKDF", false, ["deriveBits"]), n * 8));
    const te = (x) => new TextEncoder().encode(x);
    const ikm = await hk(auth, sec, new Uint8Array([...te("WebPush: info\0"), ...ua, ...as]), 32);
    const cek = await hk(salt, ikm, te("Content-Encoding: aes128gcm\0"), 16), nonce = await hk(salt, ikm, te("Content-Encoding: nonce\0"), 12);
    const pt = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce }, await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["decrypt"]), ct));
    assert.equal(pt.at(-1), 2);
    assert.deepEqual(JSON.parse(new TextDecoder().decode(pt.slice(0, -1))), { t: "51 Okey", b: "Ali seni masaya çağırıyor", r: "K7M2Q" });
    // Abonelik bitmişse (410) silinir
    globalThis.fetch = async () => new Response("", { status: 410 });
    await send(a, { a: "inv", c: cb, r: "K7M2Q" });
    const bp = store[Object.keys(store).find((x) => x.startsWith("p:") && store[x].name == "Veli")];
    assert.deepEqual(bp.ps, []);
  } finally { globalThis.fetch = of; }
});

test("yönetici sayfası: yalnızca anahtarı bilen cihaz görür, girişler ve modlar sayılır", async () => {
  const { open, send, last, store } = makeUsers();

  const src = await import("node:fs").then((fs) => fs.readFileSync(new URL("../src/worker.js", import.meta.url), "utf8"));
  assert.match(src, /const ADMIN_HASH = "[0-9a-f]{64}"/, "repoda yalnızca özet var");
  const a = await open("pidaaaaaaaaaaaa1", "Ali"), b = await open("pidbbbbbbbbbbbb1", "Veli");
  assert.equal(last(a).adm, 0);
  assert.match(await send(b, { a: "adm" }), /Yetkin yok/);
  assert.match(await send(b, { a: "admc", k: "yanlis" }), /Geçersiz/);
  assert.equal(store.admin, undefined);
  store.admin = ["pidaaaaaaaaaaaa1"]; // gerçek anahtar repoda olmadığından doğrudan kayıt
  await send(a, { a: "lg", m: "bot" }); await send(a, { a: "lg", m: "bot" }); await send(b, { a: "lg", m: "izle" }); await send(b, { a: "lg", m: "kotu" });
  await send(b, { a: "res", k: "R1:1:1", p: 10, rk: 1, c: 2, r: "R1", o: "x", md: "oda" });
  a.out.length = 0; await send(a, { a: "adm" });
  const L = a.out.find((x) => Array.isArray(x.adm)).adm;
  const va = L.find((x) => x.n == "Ali"), vb = L.find((x) => x.n == "Veli");
  assert.deepEqual(va.md, { bot: 2 }); assert.equal(va.v, 1); assert.ok(va.f && va.l);
  assert.deepEqual(vb.md, { izle: 1 }); assert.deepEqual(vb.gm, { oda: 1 }); assert.equal(vb.g, 1); assert.equal(vb.w, 1);
  assert.ok(!("ps" in va) && !("fr" in va), "listede gizli alan yok");

});

test("yönetici listesi: sayım başlamadan önceki (hiç girmemiş) eski profiller görünmez", async () => {
  const { open, send, store } = makeUsers();
  const a = await open("pidaaaaaaaaaaaa1", "Ali");
  store["p:pideskieskieski1"] = { name: "Eski", code: "ESKI11", fr: [], iv: [], st: { n: 5, w: 2 } };
  store.admin = ["pidaaaaaaaaaaaa1"];
  await send(a, { a: "adm" });
  assert.deepEqual(a.out.find((x) => Array.isArray(x.adm)).adm.map((x) => x.n), ["Ali"]);
  const e = await open("pideskieskieski1", "Eski"); void e;
  await send(a, { a: "adm" });
  assert.deepEqual(a.out.find((x) => Array.isArray(x.adm)).adm.map((x) => x.n).sort(), ["Ali", "Eski"], "girince listeye eklenir");
});

test("turnuva: 4 kişilik kurulur, yarı finaller ve final oynanır, şampiyon belirlenir", async () => {
  const { users, open, send, last } = makeUsers();
  const rooms = {}, P = ["pidaaaaaaaaaaaa1", "pidbbbbbbbbbbbb1", "pidcccccccccccc1", "piddddddddddddd1"], N = ["Ali", "Veli", "Can", "Deniz"];
  users.env = { ROOMS: { idFromName: (r) => r, get: (r) => ({ fetch: async (u, o) => { if (!rooms[r]) { rooms[r] = await makeRoom(); rooms[r].room.env = { USERS: { idFromName: () => 1, get: () => ({ fetch: (u2, o2) => users.fetch(new Request(u2, o2)) }) } }; } return rooms[r].room.fetch(new Request(u, o)); } }) } };
  const W = []; for (let k = 0; k < 4; k++) W.push(await open(P[k], N[k]));
  await send(W[0], { a: "tnew", sz: 4 });
  const id = last(W[0]).tr.id; assert.match(id, /^[A-Z0-9]{6}$/);
  assert.match(await send(W[0], { a: "tstart" }), /4 kişi gerekli/);
  for (let k = 1; k < 4; k++) assert.equal(await send(W[k], { a: "tjoin", id: id.toLowerCase() }), undefined);
  assert.equal(last(W[0]).tr.ps.length, 4);
  assert.match(await send(W[1], { a: "tstart" }), /kuran başlatır/);
  assert.equal(await send(W[0], { a: "tstart" }), undefined);
  let tr = last(W[0]).tr; assert.equal(tr.st, "run"); assert.equal(tr.rd[0].tb.length, 2);
  // bir masa oynanır: masada sadece turnuva oyuncuları oturur, oyun bitince sonuç turnuvaya gider
  const play = async (tb, tots) => {
    const R = rooms[tb.r]; const ws = [];
    for (const q of tb.ps) { const k = N.indexOf(q.n); ws.push(await R.connect(P[k], N[k])); }
    const x = await R.connect("pidxxxxxxxxx1", "Yabanci"); assert.equal(R.room.pids.includes("pidxxxxxxxxx1"), false, "yabancı oturamaz");
    assert.equal(R.room.view(0).tr.lb.startsWith("🏆 Turnuva"), true);
    await R.send(ws[0], { a: "start" });
    const g = R.room.g; g.ph = "end"; g.tot = g.p.map((p, k) => (p.bot ? 0 : tots[tb.ps.findIndex((q) => q.n == p.name)]));
    await R.room.commit(false); void x;
  };
  await play(tr.rd[0].tb[0], [300, -50]); tr = last(W[0]).tr;
  assert.equal(tr.rd.length, 1, "diğer masa bitmeden final yok");
  await play(tr.rd[0].tb[1], [120, 400]); tr = last(W[0]).tr;
  assert.equal(tr.rd.length, 2); assert.equal(tr.rd[1].lb, "Final");
  const fin = tr.rd[1].tb[0], w0 = tr.rd[0].tb[0].ps.find((q) => q.up).n, w1 = tr.rd[0].tb[1].ps.find((q) => q.up).n;
  assert.deepEqual(fin.ps.map((q) => q.n), [w0, w1], "masa birincileri (en az puan) finalde");
  await play(fin, [500, 90]); tr = last(W[0]).tr;
  assert.equal(tr.st, "done"); assert.equal(tr.w, w1);
  assert.equal(await send(W[0], { a: "tleave" }), undefined); assert.equal(last(W[0]).tr, null);
});

test("aksesuarlar birincilikle açılır, oyuncu kartı masadaki herkese görünür", async () => {
  const { open, send, last, store } = makeUsers();
  const a = await open("pidaaaaaaaaaaaa1", "Ali"), b = await open("pidbbbbbbbbbbbb1", "Veli");
  await send(a, { a: "acc", v: "hkgb" }); assert.equal(last(a).me.ac, "", "hiç birinciliği yok: hiçbiri açık değil");
  store["p:pidaaaaaaaaaaaa1"].st = { n: 9, w: 6, pt: 100 };
  await send(a, { a: "acc", v: "hfgb" }); assert.equal(last(a).me.ac, "gb", "fes 10 birincilikte açılır");
  await send(a, { a: "acc", v: "hkgb" }); assert.equal(last(a).me.ac, "hkgb");
  b.out.length = 0; await send(b, { a: "pcard", c: last(a).me.c });
  const pc = b.out.find((x) => x.pcard).pcard; assert.equal(pc.n, "Ali"); assert.equal(pc.ac, "hkgb"); assert.deepEqual(pc.st, { n: 9, w: 6, pt: 100 }); assert.equal(pc.fr, 0);
  await send(b, { a: "pvq", cs: [last(a).me.c] }); const r = b.out.find((x) => x.pvs); assert.equal(r.pac[last(a).me.c], "hkgb"); assert.equal(r.pws[last(a).me.c], 6);
});
