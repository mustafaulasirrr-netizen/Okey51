import { test } from "node:test";
import assert from "node:assert/strict";
import { makeRoom, makeUsers } from "./helpers.mjs";

test("profil oluşur, arkadaş kodla karşılıklı eklenir, çevrimiçi görünür", async () => {
  const { open, send, last, close } = makeUsers();
  const a = await open("pidaaaaaaaaaaaa1", "Ali"), b = await open("pidbbbbbbbbbbbb1", "Veli");
  const ca = last(a).me.c, cb = last(b).me.c;
  assert.match(ca, /^[A-Z0-9]{6}$/); assert.notEqual(ca, cb);
  assert.match(await send(a, { a: "add", c: ca }), /kendi kodun/);
  assert.match(await send(a, { a: "add", c: "ZZZZZZ" }), /bulunamadı/);
  assert.equal(await send(a, { a: "add", c: cb.toLowerCase() }), undefined);
  assert.deepEqual(last(a).fr, [{ c: cb, n: "Veli", on: 1, pl: 0, pv: 0, s: { n: 0, w: 0, pt: 0 } }]);
  assert.deepEqual(last(b).fr, [{ c: ca, n: "Ali", on: 1, pl: 0, pv: 0, s: { n: 0, w: 0, pt: 0 } }], "karşı taraf da listede görür");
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
