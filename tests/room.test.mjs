import { test } from "node:test";
import assert from "node:assert/strict";
import { makeRoom, tile } from "./helpers.mjs";

const seats = (room) => room.g.p.map((p) => p.name);

test("oda sahibi başlatır, eksik yerlere bot oturur", async () => {
  const { room, connect, send } = await makeRoom();
  const a = await connect("pidaaaaaaaa1", "Ali"), b = await connect("pidbbbbbbbb1", "Veli");
  assert.match(await send(b, { a: "start" }), /oda sahibi/);
  assert.equal(await send(a, { a: "start" }), undefined);
  assert.equal(room.g.ph, "play");
  assert.deepEqual(seats(room), ["Ali", "Veli", "Bot 2", "Bot 3"]);
  assert.equal(room.g.h[0].length + room.g.h[1].length, 29, "başlayan 15, diğerleri 14 taş");
});

test("bekleme odasından çıkan yer kaplamaz", async () => {
  const { room, connect, leave } = await makeRoom();
  const a = await connect("pidaaaaaaaa1", "Ali");
  await connect("pidbbbbbbbb1", "Veli");
  await leave(a);
  assert.deepEqual(seats(room), ["Veli"], "Veli artık oda sahibi");
});

test("aynı isimle başka tarayıcıdan gelen eski yerine geçer, isim iki kez görünmez", async () => {
  const { room, connect, leave } = await makeRoom();
  const ws = await Promise.all(["Ali", "Veli", "Can", "Ece"].map((n, k) => connect("pidold000000" + k, n)));
  await room.webSocketMessage(ws[0], JSON.stringify({ a: "start" }));
  for (const w of ws) await leave(w);
  await connect("pidnew000001", "Veli");
  assert.deepEqual(seats(room), ["Ali", "Veli", "Can", "Ece"]);
  assert.equal(room.pids[1], "pidnew000001");
});

test("oyun bitince oda sahibi olmadan yeni oyun kurulabilir", async () => {
  const { room, connect, leave, send } = await makeRoom();
  const ws = await Promise.all(["Ali", "Veli", "Can", "Ece"].map((n, k) => connect("pidold000000" + k, n)));
  await room.webSocketMessage(ws[0], JSON.stringify({ a: "start" }));
  room.g.ph = "end";
  for (const w of ws) await leave(w);
  const v = await connect("pidnew000001", "Veli"), c = await connect("pidnew000002", "Can");
  assert.equal(await send(v, { a: "new" }), undefined);
  assert.deepEqual(seats(room), ["Veli", "Can"], "sadece bağlı olanlar kalır");
  assert.equal(await send(v, { a: "start" }), undefined);
  assert.equal(room.g.ph, "play");
});

test("işlek atılan taş soldan alınamaz, desteden çekilir", async () => {
  const { room, connect, send } = await makeRoom();
  const a = await connect("pidaaaaaaaa1", "Ali"), b = await connect("pidbbbbbbbb1", "Veli");
  await send(a, { a: "start" });
  const g = room.g, t = tile(0, 6);
  g.tb = [{ o: 1, t: "s", a: [tile(0, 3), tile(0, 4), tile(0, 5)] }];
  g.h[0] = [t, tile(1, 11), tile(3, 2)]; g.t = 0; g.d = 1; g.dd = null;
  assert.equal(await send(a, { a: "disc", t }), undefined);
  assert.equal(g.pen[0], 500);
  assert.match(await send(b, { a: "take" }), /İşlek atılan taş alınamaz/);
  assert.equal(await send(b, { a: "draw" }), undefined);
  assert.equal(g.d, 1);
});

test("rövanş aynı oyuncularla puanları sıfırlayıp yeniden başlatır", async () => {
  const { room, connect, send } = await makeRoom();
  const a = await connect("pidaaaaaaaa1", "Ali"), b = await connect("pidbbbbbbbb1", "Veli");
  await send(a, { a: "start" });
  assert.match(await send(b, { a: "again" }), /bitmedi/);
  Object.assign(room.g, { ph: "end", tot: [300, -100, 900, 450], n: 11, cats: { 1: 1000 }, hist: [{}] });
  assert.equal(await send(b, { a: "again" }), undefined);
  assert.equal(room.g.ph, "play");
  assert.equal(room.g.n, 1);
  assert.deepEqual(room.g.tot, [0, 0, 0, 0]);
  assert.deepEqual(room.g.hist, []);
  assert.deepEqual(seats(room), ["Ali", "Veli", "Bot 2", "Bot 3"]);
});

test("biten oyun odanın puan tablosuna bir kez yazılır, botlar sayılmaz", async () => {
  const { room, connect, send, store } = await makeRoom();
  const a = await connect("pidaaaaaaaa1", "Ali"), b = await connect("pidbbbbbbbb1", "Veli");
  await send(a, { a: "start" });
  Object.assign(room.g, { ph: "end", tot: [300, -100, 900, 450] });
  await room.commit(false);
  await room.commit(false);
  assert.equal(store.st.games.length, 1);
  assert.equal(store.st.n, 1);
  assert.deepEqual(store.st.p.veli, { n: "Veli", g: 1, w: 1, t: -100, b: -100 });
  assert.deepEqual(store.st.p.ali, { n: "Ali", g: 1, w: 0, t: 300, b: 300 });
  assert.equal(Object.keys(store.st.p).length, 2);
  await send(a, { a: "again" });
  Object.assign(room.g, { ph: "end", tot: [-50, 200, 900, 450] });
  await room.commit(false);
  assert.deepEqual(store.st.p.ali, { n: "Ali", g: 2, w: 1, t: 250, b: -50 });
  const view = b.out.at(-1).g;
  assert.ok(view.st && view.st.games.length == 2, "tablo oyunculara gönderilir");
});

test("sesli sohbet: katılanlar ve mikrofonu kapalılar herkese bildirilir", async () => {
  const { connect, send } = await makeRoom();
  const a = await connect("pidaaaaaaaa1", "Ali"), b = await connect("pidbbbbbbbb1", "Veli");
  await send(a, { a: "vjoin" });
  await send(b, { a: "vjoin" });
  await send(b, { a: "vmute", m: 1 });
  const last = a.out.filter((m) => m.vc).at(-1);
  assert.deepEqual(last.vc.sort(), [0, 1]);
  assert.deepEqual(last.vm, [1]);
  await send(a, { a: "rtc", to: 1, d: { sdp: { type: "offer", sdp: "x" } } });
  assert.deepEqual(b.out.at(-1), { rtc: { from: 0, d: { sdp: { type: "offer", sdp: "x" } } } });
});

test("masadaki yardımcı düğmeleri sadece oda sahibi değiştirir, herkes için geçerli", async () => {
  const { room, connect, send } = await makeRoom();
  const a = await connect("pidaaaaaaaa1", "Ali"), b = await connect("pidbbbbbbbb1", "Veli");
  await send(a, { a: "cfg", cfg: { isl: 1, per10: 1, sol10: 1, lim2: 1, okal: 1, tl: 45 } });
  assert.match(await send(b, { a: "ui", k: "diz", v: 0 }), /oda sahibi/);
  assert.equal(await send(a, { a: "ui", k: "diz", v: 0 }), undefined);
  assert.equal(b.out.at(-1).g.cfg.diz, 0, "Veli'nin ekranına da gider");
  assert.equal(await send(a, { a: "cfg", cfg: { isl: 0, tl: 30 } }), undefined);
  assert.equal(room.g.cfg.diz, 0, "ev kuralı değişince düğme ayarı korunur");
  await send(a, { a: "start" });
  assert.equal(await send(a, { a: "ui", k: "say", v: 0 }), undefined, "oyun sırasında da değişir");
  assert.deepEqual([room.g.cfg.diz, room.g.cfg.say, room.g.cfg.cift], [0, 0, undefined]);
  assert.match(await send(a, { a: "ui", k: "xx", v: 0 }), /Bilinmeyen/);
});

test("el arasında hamle yapılamaz, süre dolunca yeni el dağıtılır", async () => {
  const { room, connect, send } = await makeRoom();
  const a = await connect("pidaaaaaaaa1", "Ali");
  await send(a, { a: "start" });
  Object.assign(room.g, { ph: "ara", at: Date.now() + 5000, au: Date.now() + 10000 });
  assert.match(await send(a, { a: "draw" }), /Yeni el dağıtılıyor/);
  await room.alarm();
  assert.equal(room.g.ph, "ara", "süre dolmadan dağıtılmaz");
  room.g.au = Date.now() - 1;
  await room.alarm();
  assert.equal(room.g.ph, "play");
  assert.equal(room.g.n, 2);
});

test("yeni elde karıştırma animasyonu bitene kadar süre işlemez, bot da beklemez hamle yapmaz", async () => {
  const { room, connect, send } = await makeRoom();
  const a = await connect("pidaaaaaaaa1", "Ali");
  let alarmAt = 0; room.ctx.storage.setAlarm = async (t) => { alarmAt = t; };
  await send(a, { a: "start" });
  assert.ok(room.g.gr > Date.now() + 1500);
  assert.equal(room.g.ts, room.g.gr, "ilk oyuncunun sayacı animasyondan sonra başlar");
  room.g.t = 1; await room.schedule();
  assert.ok(alarmAt >= room.g.gr, "bot animasyon bitmeden oynamaz");
});

test("oyun sürerken gelen izleyici olur, Oyuna otur ile boş yere kendisi oturur", async () => {
  const { room, connect, send, leave } = await makeRoom();
  const a = await connect("pidaaaaaaaa1", "Ali");
  await send(a, { a: "start" });
  const c = await connect("pidccccccc01", "Can");
  assert.deepEqual(seats(room), ["Ali", "Bot 1", "Bot 2", "Bot 3"], "otomatik oturmadı");
  assert.equal(room.seatOf(c), -1, "izleyici");
  const v = c.out.findLast((m) => m.g).g;
  assert.deepEqual(v.p.map((p) => p.fr), [0, 1, 1, 1], "botların yeri boş görünür");
  assert.match(await send(c, { a: "sit", k: 0 }), /dolu/);
  assert.equal(await send(c, { a: "sit", k: 2 }), undefined);
  assert.deepEqual(seats(room), ["Ali", "Bot 1", "Can", "Bot 3"]);
  assert.equal(room.seatOf(c), 2);
  await leave(c);
  const c2 = await connect("pidccccccc02", "Can");
  assert.equal(room.seatOf(c2), 2, "kendi yerinden düşen aynı isimle geri oturur");
});

test("izleyici oyuncuların elini görmez ama sesli sohbete katılabilir", async () => {
  const { room, connect, send } = await makeRoom();
  const a = await connect("pidaaaaaaaa1", "Ali");
  await send(a, { a: "start" });
  const c = await connect("pidccccccc01", "Can");
  const v = c.out.findLast((m) => m.g).g;
  assert.ok(v.h.every((h) => h.every((t) => t === null)), "eller gizli");
  assert.equal(await send(c, { a: "vjoin" }), undefined);
  const vl = c.out.findLast((m) => m.vc);
  assert.ok(vl.me >= 10, "izleyicinin ses kimliği");
  assert.deepEqual(vl.vc, [vl.me]);
  assert.equal(vl.vn[vl.me], "Can");
  await send(a, { a: "vjoin" });
  a.out.length = 0; c.out.length = 0;
  await room.webSocketMessage(c, JSON.stringify({ a: "rtc", to: 0, d: { x: 1 } }));
  assert.deepEqual(a.out.find((m) => m.rtc).rtc, { from: vl.me, d: { x: 1 } }, "izleyiciden oyuncuya iletildi");
});

test("bot süresi oda sahibince her an değişir, botlar o kadar bekler", async () => {
  const { room, connect, send, store } = await makeRoom();
  let at = 0; room.ctx.storage.setAlarm = async (t) => { at = t; };
  const a = await connect("pidaaaaaaaa1", "Ali"), b = await connect("pidbbbbbbbb1", "Veli");
  assert.match(await send(b, { a: "bd", v: 1 }), /oda sahibi/);
  await send(a, { a: "start" });
  assert.equal(await send(a, { a: "bd", v: 8 }), undefined);
  assert.equal(room.g.cfg.bd, 8);
  room.g.t = 2; room.g.ts = Date.now(); room.g.gr = 0; await room.schedule();
  assert.ok(at - room.g.ts >= 7900 && at - room.g.ts <= 8100, "bot 8 sn bekler");
});

test("emoji tepkisi herkese anlık gider, kaydedilmez, izleyici gönderemez", async () => {
  const { room, connect, send, store } = await makeRoom();
  const a = await connect("pidaaaaaaaa1", "Ali"), b = await connect("pidbbbbbbbb1", "Veli");
  await send(a, { a: "start" });
  const c = await connect("pidccccccc01", "Can");
  b.out.length = 0; c.out.length = 0;
  assert.equal(await send(a, { a: "rx", e: "👏", to: 1, pk: 99 }), undefined);
  const r = b.out.find((m) => m.rx).rx;
  assert.equal(r.f, 0); assert.equal(r.e, "👏"); assert.equal(r.to, 1); assert.equal(r.pk, -1);
  assert.ok(c.out.some((m) => m.rx), "izleyici de görür");
  assert.ok(!JSON.stringify(store).includes("👏"), "kaydedilmez");
  b.out.length = 0;
  await send(a, { a: "rx", e: "👏", to: 1 });
  assert.ok(!b.out.some((m) => m.rx), "çok hızlı tekrar yok sayılır");
  await send(b, { a: "rx", e: "<script>", to: 0 });
  assert.ok(!a.out.some((m) => m.rx), "listede olmayan emoji yok sayılır");
  assert.match(await send(c, { a: "rx", e: "😂", to: 0 }), /İzleyiciler/);
});

test("alıştırma masası: ipucu sadece orada ve sırası gelene verilir", async () => {
  const { room, connect, send } = await makeRoom();
  const a = await connect("pidaaaaaaaa1", "Ali");
  await send(a, { a: "start", prac: 1 });
  assert.equal(room.g.cfg.hint, 1); assert.equal(room.g.cfg.tl, 60);
  room.g.t = 0; room.g.d = 0;
  assert.equal(await send(a, { a: "hint" }), undefined);
  const h = a.out.find((m) => m.hint).hint;
  assert.ok("tk" in h, "çekme önerisi"); assert.equal(h.d, 0);
  room.g.d = 1; room.g.h[0].push(room.g.pile.pop());
  await send(a, { a: "hint" });
  const h2 = a.out.find((m) => m.hint).hint;
  assert.ok(room.g.h[0].includes(h2.ds), "atılacak taş elde");
  room.g.t = 1; assert.match(await send(a, { a: "hint" }), /Sıra/);
  const { connect: c2, send: s2 } = await makeRoom();
  const b = await c2("pidbbbbbbbb1", "Veli"); await s2(b, { a: "start" });
  assert.match(await s2(b, { a: "hint" }), /alıştırma|Sıra/);
});

test("botlara karşı oyunda herkes çıkınca oyun durur, dönünce süre kaldığı yerden devam eder", async () => {
  const { room, connect, leave } = await makeRoom();
  let at = null; room.ctx.storage.setAlarm = async (t) => { at = t; }; room.ctx.storage.deleteAlarm = async () => { at = null; };
  const a = await connect("pidaaaaaaaa1", "Ali");
  await room.webSocketMessage(a, JSON.stringify({ a: "start" }));
  room.g.t = 1; room.g.ts = Date.now() - 2000; await room.schedule();
  assert.ok(at, "bot sırası zamanlandı");
  const ts0 = room.g.ts, t0 = room.g.t, h0 = JSON.stringify(room.g.h);
  await leave(a);
  assert.equal(at, null, "zamanlayıcı silindi");
  assert.ok(room.g.pz, "oyun durdu");
  await room.alarm(); // geç gelen alarm da oynatmaz
  assert.equal(room.g.t, t0); assert.equal(JSON.stringify(room.g.h), h0);
  room.g.pz -= 60000; // bir dakika sonra döndü
  const a2 = await connect("pidaaaaaaaa1", "Ali");
  assert.equal(room.g.pz, undefined);
  assert.ok(room.g.ts - ts0 >= 59000, "süre bekleme kadar ileri kaydı");
  assert.ok(at, "oyun devam ediyor");
  assert.equal(room.g.p[0].off, 0); void a2;
});

test("arkadaş çıkınca yerine bot ancak oda sahibi onaylarsa oynar, dönünce kendisi devam eder", async () => {
  const { room, connect, send, leave } = await makeRoom();
  let at = null; room.ctx.storage.setAlarm = async (t) => { at = t; }; room.ctx.storage.deleteAlarm = async () => { at = null; };
  const a = await connect("pidaaaaaaaa1", "Ali"), b = await connect("pidbbbbbbbb1", "Veli");
  await send(a, { a: "start" });
  await leave(b);
  assert.ok(!room.g.pz, "oyun durmadı");
  room.g.t = 1; room.g.d = 0; room.g.gr = 0; await room.schedule();
  assert.equal(at, null, "Veli'nin sırasında onay beklenir");
  const h1 = room.g.h[1].length; await room.alarm(); assert.equal(room.g.t, 1); assert.equal(room.g.h[1].length, h1, "bot oynamadı");
  const v = a.out.findLast((m) => m.g).g; assert.equal(v.own, 0); assert.equal(v.p[1].away, 1); assert.equal(v.p[1].bk, 0);
  const c = await connect("pidccccccc01", "Can"); // izleyici onaylayamaz
  assert.match(await send(c, { a: "bok", k: 1 }), /oda sahibi/);
  assert.match(await send(a, { a: "bok", k: 1 }), /geri bağlanabilir, (30|29) sn/, "ilk 30 sn geri dönmesi beklenir");
  assert.ok(room.g.p[1].oa && room.view(0).p[1].rw > 25000, "istemci kalan bekleme süresini görür");
  room.g.p[1].oa -= 31000;
  assert.equal(await send(a, { a: "bok", k: 1 }), undefined);
  assert.ok(at && at - Date.now() < 2000, "onaydan sonra bot hemen oynar");
  await room.alarm(); assert.notEqual(room.g.t, 1, "bot Veli yerine oynadı");
  const b2 = await connect("pidbbbbbbbb1", "Veli");
  assert.equal(room.g.p[1].off, 0); assert.equal(room.g.p[1].ok, 0, "dönünce onay sıfırlanır"); void b2;
});

test("oda sahibi çıkarsa onay masadaki sıradaki kişiye geçer", async () => {
  const { room, connect, send, leave } = await makeRoom();
  const a = await connect("pidaaaaaaaa1", "Ali"), b = await connect("pidbbbbbbbb1", "Veli");
  await send(a, { a: "start" });
  await leave(a);
  assert.equal(room.owner(), 1);
  room.g.p[0].oa -= 31000;
  assert.equal(await send(b, { a: "bok", k: 0 }), undefined);
  assert.equal(room.g.p[0].ok, 1);
});

test("davetle gelen önce izler, koltuğunu kendisi seçer; oyun sırası koltuklara göre", async () => {
  const { room, send } = await makeRoom();
  const mk = async (pid, name, pick) => { const ws = { readyState: 1, att: null, out: [], serializeAttachment(a) { this.att = a; }, deserializeAttachment() { return this.att; }, send(m) { this.out.push(JSON.parse(m)); }, close() {} };
    room.ctx.getWebSockets = ((socks) => () => socks.filter((s) => s.readyState === 1))(room.__s = (room.__s || []).concat(ws));
    await room.webSocketMessage(ws, JSON.stringify({ a: "hello", pid, name, pick })); return ws; };
  const a = await mk("pidaaaaaaaa1", "Ali", 1); // oda boş: sahibi olarak oturur
  assert.equal(room.g.p.length, 1); assert.equal(room.g.p[0].sk, 0);
  const b = await mk("pidbbbbbbbb1", "Veli", 1);
  assert.equal(room.g.p.length, 1, "Veli henüz oturmadı");
  assert.deepEqual(b.out.findLast((m) => m.g).g.ws, ["Veli"], "yancı masasında");
  assert.match(await send(b, { a: "sitl", s: 0 }), /dolu/);
  assert.equal(await send(b, { a: "sitl", s: 2 }), undefined);
  assert.equal(room.g.p[1].sk, 2); assert.deepEqual(b.out.findLast((m) => m.g).g.ws, []);
  assert.equal(await send(b, { a: "sitl", s: 3 }), undefined, "yer değiştirir"); assert.equal(room.g.p[1].sk, 3);
  const c = await mk("pidccccccc01", "Can", 1);
  assert.match(await send(c, { a: "sitl", s: 3 }), /dolu/);
  assert.equal(await send(c, { a: "sitl", s: 1 }), undefined);
  assert.equal(await send(c, { a: "stand" }), undefined, "izleyici moduna geçer");
  assert.equal(room.g.p.length, 2); assert.deepEqual(c.out.findLast((m) => m.g).g.ws, ["Can"]);
  await send(a, { a: "start" });
  assert.deepEqual(room.g.p.map((p) => p.name), ["Ali", "Bot 1", "Bot 2", "Veli"], "Veli 3. koltukta");
  assert.equal(room.pids[3], "pidbbbbbbbb1");
});

test("oda sahibi izleyiciye geçerse sahiplik masadaki sıradakine geçer, koltuklar döner", async () => {
  const { room, connect, send } = await makeRoom();
  const a = await connect("pidaaaaaaaa1", "Ali"), b = await connect("pidbbbbbbbb1", "Veli");
  await send(b, { a: "sitl", s: 2 });
  await send(a, { a: "stand" });
  assert.equal(room.g.p[0].name, "Veli"); assert.equal(room.g.p[0].sk, 0);
  assert.equal(await send(a, { a: "sitl", s: 2 }), undefined, "Ali Veli'nin karşısına oturur");
  assert.equal(room.g.p[1].sk, 2);
});

test("oyun sırasında izleyiciye geçen oyuncunun yerine bot oynar, Oyuna otur ile geri döner; izleyici sesli sohbete katılır", async () => {
  const { room, connect, send } = await makeRoom();
  const a = await connect("pidaaaaaaaa1", "Ali"), b = await connect("pidbbbbbbbb1", "Veli");
  await send(a, { a: "start" });
  const h1 = room.g.h[1].slice();
  assert.equal(await send(b, { a: "stand" }), undefined);
  assert.equal(room.g.p[1].bot, 1); assert.deepEqual(room.g.h[1], h1, "eli bot devraldı");
  const v = b.out.findLast((m) => m.g).g;
  assert.ok(v.ws.includes("Veli"), "yancı masasında"); assert.equal(v.p[1].fr, 1, "yer boş görünür");
  assert.equal(await send(b, { a: "vjoin" }), undefined, "izleyici mikrofonla katılır");
  assert.equal(await send(b, { a: "sit", k: 1 }), undefined);
  assert.equal(room.g.p[1].name, "Veli"); assert.ok(!room.g.p[1].bot);
});

test("eşli oyun: karşılıklı oturanların puanı toplanır, az olan takımın ikisi de kazanmış sayılır", async () => {
  const { room, connect, send } = await makeRoom();
  const a = await connect("pidaaaaaaaa1", "Ali"), b = await connect("pidbbbbbbbb1", "Veli");
  const c = await connect("pidcccccccc1", "Can"), d = await connect("piddddddddd1", "Deniz"); void b; void c; void d;
  assert.equal(await send(a, { a: "cfg", cfg: { es: 1, isl: 1 } }), undefined); assert.equal(room.g.cfg.es, 1);
  await send(a, { a: "start" });
  room.g.ph = "end"; room.g.tot = [100, -50, 120, 400]; // takım 0-2: 220, takım 1-3: 350
  await room.commit(false);
  const w = Object.values(room.st.p).filter((e) => e.w).map((e) => e.n).sort();
  assert.deepEqual(w, [room.g.p[0].name, room.g.p[2].name].sort());
});


test("masaya vur: 20. saniyeden önce olmaz, turda bir kez, herkese gider", async () => {
  const { room, connect, send } = await makeRoom();
  const a = await connect("pidaaaaaaaa1", "Ali"), b = await connect("pidbbbbbbbb1", "Veli");
  await send(a, { a: "start" });
  const c = await connect("pidccccccc01", "Can");
  room.g.t = 1; room.g.ts = Date.now() - 5000;
  assert.match(await send(a, { a: "knock" }), /sn daha bekle/);
  room.g.ts = Date.now() - 21000; b.out.length = 0; c.out.length = 0;
  assert.equal(await send(a, { a: "knock" }), undefined);
  const k = b.out.find((m) => m.kn).kn;
  assert.equal(k.f, 0); assert.equal(k.to, 1);
  assert.ok(c.out.some((m) => m.kn), "izleyici de görür");
  assert.match(await send(a, { a: "knock" }), /zaten/);
  b.out.length = 0;
  assert.equal(await send(b, { a: "knock" }), undefined);
  assert.ok(!b.out.some((m) => m.kn), "sırası gelen kendine vuramaz");
  assert.match(await send(c, { a: "knock" }), /İzleyiciler/);
  room.g.ts = Date.now() - 22000; // yeni tur (farklı başlangıç zamanı)
  assert.equal(await send(a, { a: "knock" }), undefined, "yeni turda yine vurabilir");
});
