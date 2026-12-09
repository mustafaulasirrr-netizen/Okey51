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
  assert.deepEqual(last(a).fr, [{ c: cb, n: "Veli", on: 1, pl: 0, pv: 0 }]);
  assert.deepEqual(last(b).fr, [{ c: ca, n: "Ali", on: 1, pl: 0, pv: 0 }], "karşı taraf da listede görür");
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
