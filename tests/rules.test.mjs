import { test } from "node:test";
import assert from "node:assert/strict";
import { useGame, discard, doOpen, work, fin, endDraw, nextHand, CF, ARA_SONUC, ARA_TABLO } from "../src/rules.js";
import { tile, SAHTE, dealWith, newGame } from "./helpers.mjs";

const RED = 0, BLUE = 1, BLACK = 2, YELLOW = 3;

test("renk değeri göstergeden belirlenir ve 11 el boyunca kalır", () => {
  const g = newGame();
  dealWith(g, tile(BLUE, 5));
  assert.deepEqual(g.cats, { [BLUE]: 1000 }, "ilk gösterge rengi 1000");
  g.n = 2; dealWith(g, tile(BLUE, 9));
  g.n = 3; dealWith(g, tile(BLUE, 2, 1));
  assert.deepEqual(g.cats, { [BLUE]: 1000 }, "aynı renk tekrar gelince değişmez");
  g.n = 4; dealWith(g, tile(RED, 7));
  assert.equal(g.cats[RED], 800, "ikinci gelen renk 800");
  g.n = 5; dealWith(g, tile(BLACK, 1));
  assert.equal(g.cats[BLACK], 600, "üçüncü gelen renk 600");
  g.n = 6; dealWith(g, tile(YELLOW, 13));
  assert.equal(g.cats[YELLOW], 1000, "dördüncü renk 1000");
  g.n = 7; dealWith(g, tile(RED, 3));
  assert.deepEqual(g.cats, { [RED]: 800, [BLUE]: 1000, [BLACK]: 600, [YELLOW]: 1000 });
});

test("sahte okey gösterge renk sırasını etkilemez", () => {
  const g = newGame();
  dealWith(g, SAHTE);
  assert.equal(g.sahte, 1);
  assert.deepEqual(g.cats, {});
  g.n = 2; dealWith(g, tile(BLACK, 4));
  assert.deepEqual(g.cats, { [BLACK]: 1000 });
});

function finishWith(g, ind, n) {
  g.n = n; dealWith(g, ind);
  g.h[0] = []; // A bitirdi
  const cats = { ...g.cats };
  fin(0, tile(YELLOW, 6)); // bitiren taşın rengi değeri etkilemez
  g.cats = cats; // fin sonraki eli rastgele göstergeyle dağıtır; sınamada o rengi saymıyoruz
  return g.sm.cat;
}

test("elin değeri göstergenin rengine göre hesaplanır", () => {
  const g = newGame();
  assert.equal(finishWith(g, tile(BLUE, 5), 1), 1000);
  assert.equal(finishWith(g, tile(RED, 5), 2), 800);
  assert.equal(finishWith(g, tile(BLUE, 8), 3), 1000);
  assert.equal(finishWith(g, tile(BLACK, 8), 4), 600);
});

test("sahte okey göstergeli el 2000, 11. elde de", () => {
  const g = newGame();
  assert.equal(finishWith(g, SAHTE, 3), 2000);
  assert.equal(finishWith(g, SAHTE, 11), 2000);
  assert.equal(g.ph, "end", "11. el bitince oyun biter");
});

test("11. el sahte değilse her renk 1000", () => {
  const g = newGame();
  finishWith(g, tile(BLUE, 5), 1);
  finishWith(g, tile(RED, 5), 2); // kırmızı 800
  assert.equal(finishWith(g, tile(RED, 9), 11), 1000);
});

test("işlek taş: 500 ceza, taş yerde kalır ve kilitlenir", () => {
  const g = newGame();
  dealWith(g, tile(BLACK, 1));
  g.tb = [{ o: 1, t: "s", a: [tile(RED, 3), tile(RED, 4), tile(RED, 5)] }];
  const t = tile(RED, 6);
  g.h[0] = [t, tile(BLUE, 11), tile(YELLOW, 2)];
  g.t = 0; g.d = 1;
  discard(0, t);
  assert.equal(g.pen[0], 500);
  assert.equal(g.lk, t);
  assert.equal(g.ds[0].at(-1), t);
  assert.equal(g.t, 1);
});

test("son taşı işlek de olsa atıp biten ceza yemez", () => {
  const g = newGame();
  dealWith(g, tile(BLACK, 1));
  g.tb = [{ o: 1, t: "s", a: [tile(RED, 3), tile(RED, 4), tile(RED, 5)] }];
  g.o = ["s", "s", 0, 0];
  const t = tile(RED, 6);
  g.h[0] = [t]; g.t = 0; g.d = 1;
  discard(0, t);
  assert.equal(g.lk, null, "taş kilitlenmez");
  assert.ok(!(g.hist.at(-1).pl || []).some((x) => x.k == 0 && /işlek/.test(x.w)));
  assert.equal(g.ph, "ara", "el bitti");
});

test("işlek olmayan taş cezasız, kilit kalkar", () => {
  const g = newGame();
  dealWith(g, tile(BLACK, 1));
  g.tb = [{ o: 1, t: "s", a: [tile(RED, 3), tile(RED, 4), tile(RED, 5)] }];
  g.lk = 999;
  g.h[0] = [tile(BLUE, 11), tile(YELLOW, 2)];
  g.t = 0; g.d = 1;
  discard(0, tile(BLUE, 11));
  assert.equal(g.pen[0], 0);
  assert.equal(g.lk, null);
});

test("işlek cezası ev kuralından kapatılabilir", () => {
  const g = newGame({ isl: 0 });
  dealWith(g, tile(BLACK, 1));
  assert.equal(CF().isl, 0);
  g.tb = [{ o: 1, t: "s", a: [tile(RED, 3), tile(RED, 4), tile(RED, 5)] }];
  g.h[0] = [tile(RED, 6), tile(YELLOW, 2)]; g.t = 0; g.d = 1;
  discard(0, tile(RED, 6));
  assert.equal(g.pen[0], 0);
  assert.equal(g.lk, null);
});

test("düz açılış eşiği: 17 altı reddedilir, üstü kabul edilir", () => {
  const g = newGame();
  dealWith(g, tile(BLACK, 1));
  const low = [tile(RED, 1), tile(RED, 2), tile(RED, 3)];
  g.h[0] = [...low, tile(BLUE, 9), tile(YELLOW, 5)]; // iki taş kalıyor: elden bitme değil, baraj geçerli
  assert.throws(() => doOpen(0, [low]), /en az 17/);
  const hi = [[tile(RED, 11), tile(RED, 12), tile(RED, 13)], [tile(BLUE, 9), tile(BLUE, 10), tile(BLUE, 11)]];
  g.h[0] = [...hi.flat(), tile(YELLOW, 1)];
  doOpen(0, hi);
  assert.equal(g.o[0], "s");
  assert.deepEqual(g.h[0], [tile(YELLOW, 1)]);
  assert.equal(g.tb.length, 2);
});

test("geçersiz per ile açılamaz", () => {
  const g = newGame();
  dealWith(g, tile(BLACK, 1));
  const bad = [tile(RED, 11), tile(BLUE, 12), tile(RED, 13)];
  g.h[0] = [...bad, tile(YELLOW, 1)];
  assert.throws(() => doOpen(0, [bad]), /Geçersiz per/);
});

test("deste biterse: açan elde kalan × değer/100, açmayan elin değeri, ek cezalar üstüne", () => {
  const g = newGame();
  dealWith(g, tile(RED, 4)); // kırmızı 1000
  g.n = 2; dealWith(g, tile(BLACK, 4)); // siyah 800
  g.o = ["s", 0, "p", 0];
  g.h[0] = [tile(BLUE, 1), tile(RED, 5), tile(YELLOW, 9)]; // 15
  g.h[1] = [tile(BLUE, 3), tile(RED, 7)];
  g.h[2] = [g.ok >= 0 ? g.ok : SAHTE, tile(BLUE, 2)]; // okey 25 sayılır + 2
  g.h[3] = [tile(RED, 13)];
  g.pen = [0, 0, 500, 0]; // C işlek cezası yemiş
  const cats = { ...g.cats };
  endDraw();
  g.cats = cats;
  assert.equal(g.sm.w, null);
  assert.equal(g.sm.cat, 800);
  assert.deepEqual(g.sm.rows.map((r) => r.tot), [15 * 8, 800, 500 + 27 * 8 * 2, 800], "çift açanın kalanı ×2");
  assert.deepEqual(g.tot, [120, 800, 932, 800]);
  assert.equal(g.hist.at(-1).w, -1);
});

test("el geçmişi kişi kişi ayrıntı ve ceza nedenlerini tutar", () => {
  const g = newGame();
  dealWith(g, tile(BLACK, 1));
  g.tb = [{ o: 1, t: "s", a: [tile(RED, 3), tile(RED, 4), tile(RED, 5)] }];
  g.h[0] = [tile(RED, 6), tile(BLUE, 11), tile(YELLOW, 2)]; g.t = 0; g.d = 1;
  discard(0, tile(RED, 6)); // işlek
  g.o = [0, "s", 0, 0];
  g.h[1] = [tile(BLUE, 4)];
  const cats = { ...g.cats };
  endDraw(); g.cats = cats;
  const h = g.hist.at(-1);
  assert.equal(h.cat, 1000);
  assert.deepEqual(h.d[0], { o: 0, l: 13, b: 1000, e: 500 });
  assert.deepEqual(h.d[1], { o: "s", l: 4, b: 40, e: 0 });
  assert.deepEqual(h.pl, [{ k: 0, c: 500, w: "işlek taş attı" }]);
  assert.equal(g.ph, "ara", "el bitince önce el arası");
  nextHand();
  assert.deepEqual(g.pl, [], "yeni elde ceza listesi boş başlar");
});

test("el bitince kısa ara: önce sonuç, sonra tablo, sonra yeni el", () => {
  const g = newGame();
  dealWith(g, tile(BLUE, 5));
  g.h[0] = [];
  const t0 = Date.now();
  fin(0, tile(RED, 3));
  assert.equal(g.ph, "ara");
  assert.equal(g.n, 1, "yeni el henüz dağıtılmadı");
  assert.ok(g.at >= t0 + ARA_SONUC && g.au == g.at + ARA_TABLO);
  nextHand();
  assert.equal(g.ph, "play");
  assert.equal(g.n, 2);
  assert.equal(g.h[1].length, 15, "2. eli ikinci oyuncu başlar");
});

test("kendi perine taş işlemek cezasız", () => {
  const g = newGame();
  dealWith(g, tile(BLACK, 1));
  g.o = ["s", 0, 0, 0];
  g.tb = [{ o: 0, t: "s", a: [tile(RED, 3), tile(RED, 4), tile(RED, 5)] }];
  g.h[0] = [tile(RED, 6), tile(RED, 7), tile(YELLOW, 1)]; g.t = 0; g.d = 1;
  work(0, 0, tile(RED, 6)); work(0, 0, tile(RED, 7));
  assert.deepEqual(g.pen, [0, 0, 0, 0]);
  assert.deepEqual(g.pl, []);
  assert.match(g.last, /kendi perine/);
  assert.equal(g.tb[0].a.length, 5);
});

test("başkasının perine aynı turda işlenen taşlar tek kalemde toplanır", () => {
  const g = newGame();
  dealWith(g, tile(BLACK, 1));
  g.o = ["s", "s", 0, 0];
  g.tb = [{ o: 1, t: "s", a: [tile(BLUE, 7), tile(BLUE, 8), tile(BLUE, 9)] }, { o: 1, t: "s", a: [tile(RED, 2), tile(RED, 3), tile(RED, 4)] }];
  g.h[0] = [tile(BLUE, 10), tile(BLUE, 11), tile(RED, 5), tile(YELLOW, 1)]; g.t = 0; g.d = 1; g.wk = {};
  work(0, 0, tile(BLUE, 10)); work(0, 0, tile(BLUE, 11));
  assert.equal(g.pen[1], 210);
  assert.equal(g.pl.length, 1);
  assert.equal(g.pl[0].c, 210);
  assert.match(g.last, /210 ceza.*2 taş.*10 \+ 11/);
  work(0, 1, tile(RED, 5)); // başka per: ayrı kalem
  assert.equal(g.pen[1], 260);
  assert.equal(g.pl.length, 2);
});

test("çiftten bitirince herkes ×2; çift açan kaybedenin kalanı ayrıca ×2", () => {
  const g = newGame();
  dealWith(g, tile(RED, 4)); g.cats = { 0: 1000 };
  g.o = ["p", "s", "p", 0];
  g.h[0] = [];
  g.h[1] = [tile(BLUE, 3), tile(RED, 7)]; // 10
  g.h[2] = [tile(BLUE, 2), tile(BLACK, 3)]; // 5
  g.h[3] = [tile(RED, 13)];
  g.pen = [0, 0, 0, 0];
  fin(0, tile(YELLOW, 6));
  assert.equal(g.sm.x, 2);
  assert.deepEqual(g.sm.rows.map((r) => r.base), [-250, 10 * 10 * 2, 5 * 10 * 2 * 2, 1000 * 2]);
});

test("örnek: oyun 1000, çift açanın elinde 35 kaldı → 35 × 2 × 10 = 700", () => {
  const g = newGame();
  dealWith(g, tile(RED, 4)); g.cats = { 0: 1000 }; g.n = 2;
  g.o = ["s", 0, "p", 0];
  g.h[0] = [];
  g.h[1] = [tile(RED, 13)];
  g.h[2] = [tile(BLUE, 13), tile(BLUE, 12), tile(BLACK, 10)]; // 35
  g.h[3] = [tile(RED, 1)];
  g.pen = [0, 0, 0, 0];
  fin(0, tile(YELLOW, 6)); // düzden bitti: çarpan yok
  assert.equal(g.sm.cat, 1000); assert.equal(g.sm.x, 1);
  assert.equal(g.sm.rows[2].base, 700);
});

test("elden bitme: atacağı tek taş dışında hepsi per ise açılış barajı aranmaz", () => {
  const R = 0, B = 1, K = 2, Y = 3, run = (c, a, b) => Array.from({ length: b - a + 1 }, (_, k) => tile(c, a + k));
  const mk = (extra) => {
    const g = newGame(); dealWith(g, tile(K, 9)); // okey siyah 10
    const pers = [run(R, 1, 4), run(B, 1, 4), run(Y, 1, 3), run(K, 3, 5)];
    g.t = 0; g.d = 1; g.o = [0, 0, 0, 0]; g.dd = null; g.h[0] = pers.flat().concat(extra);
    return { g, pers };
  };
  let { g, pers } = mk([tile(R, 13)]);
  assert.equal(g.h[0].length, 15);
  doOpen(0, pers); // değer 17'nin altında ama el bitiyor
  assert.equal(g.o[0], "s"); assert.deepEqual(g.h[0], [tile(R, 13)]);
  assert.match(g.os[0], /elden bitiyor/);
  discard(0, tile(R, 13));
  assert.equal(g.sm.w, g.p[0].name, "son taşı atınca bitti");
  ({ g, pers } = mk([tile(R, 13), tile(Y, 11)])); // iki taş kalıyorsa baraj geçerli
  assert.throws(() => doOpen(0, pers), /en az 17/);
});

test("bitiren dışında kimse açmadıysa ×2 (elden ya da önceden açıp), başkası açtıysa yok", () => {
  const R = 0, B = 1, K = 2, Y = 3, run = (c, a, b) => Array.from({ length: b - a + 1 }, (_, k) => tile(c, a + k));
  const play = (others, elden) => {
    const g = newGame(); dealWith(g, tile(K, 9)); g.cats = { 2: 1000 };
    const pers = [run(R, 1, 4), run(B, 1, 4), run(Y, 1, 3), run(K, 3, 5)];
    g.t = 0; g.d = 1; g.dd = null; g.o = [0, ...others]; g.h[0] = pers.flat().concat(tile(R, 13));
    if (!elden) { g.o[0] = "s"; g.h[0] = [tile(R, 13)]; } // önceden açmıştı
    else doOpen(0, pers);
    discard(0, tile(R, 13));
    return g.sm;
  };
  assert.equal(play([0, 0, 0], true).x, 2, "elden, kimse açmamış: ×2");
  assert.equal(play([0, 0, 0], true).ed, 1);
  assert.equal(play(["s", 0, 0], true).x, 1, "elden ama başkası açmış: çarpan yok");
  assert.equal(play([0, 0, 0], false).x, 2, "önceden açıp tek başına bitirmek de ×2");
  assert.equal(play([0, 0, 0], false).ed, 0, "ama elden sayılmaz");
  assert.equal(play(["p", 0, 0], false).x, 1, "başkası açmışsa çarpan yok");
});

test("okey dokunulan uca işlenir; cezası yerine geçtiği sayı × 10", () => {
  const R = 0, B = 1, K = 2, Y = 3;
  const mk = () => {
    const g = newGame(); dealWith(g, tile(K, 1)); // okey siyah 2
    g.o = ["s", "s", 0, 0]; g.t = 0; g.d = 1; g.wk = {}; g.pl = []; g.pen = [0, 0, 0, 0];
    g.tb = [{ o: 1, t: "s", a: [tile(R, 8), tile(R, 9), tile(R, 10)] }, { o: 1, t: "s", a: [tile(R, 13), tile(B, 13), tile(Y, 13)] }];
    g.h[0] = [g.ok, tile(Y, 1), tile(Y, 5)];
    return g;
  };
  let g = mk(); work(0, 0, g.ok, "l");
  assert.equal(g.tb[0].s, 7, "sola: okey 7 oldu"); assert.equal(g.pen[1], 70);
  g = mk(); work(0, 0, g.ok, "r");
  assert.equal(g.tb[0].s, 8, "sağa: okey 11 oldu"); assert.equal(g.pen[1], 110);
  g = mk(); work(0, 1, g.ok);
  assert.equal(g.pen[1], 130, "13'lü pere okey: 130 (25 değil)");
  // okey sağdayken başa gerçek taş işlenince okey yerinde kalır
  g = mk(); work(0, 0, g.ok, "r"); g.h[0].push(tile(R, 7)); g.wk = {}; work(0, 0, tile(R, 7));
  assert.equal(g.tb[0].s, 7, "7-8-9-10-okey(11)");
});

test("açarken okeyin yeri ıstakadaki sıraya göre kalır", () => {
  const R = 0, K = 2;
  const g = newGame(); dealWith(g, tile(K, 1));
  g.t = 0; g.d = 1; g.o = [0, 0, 0, 0]; g.dd = null;
  const per1 = [g.ok, tile(R, 11), tile(R, 12), tile(R, 13)], per2 = [tile(K, 9), tile(K, 10), tile(K, 11)];
  g.h[0] = [...per1, ...per2, tile(R, 3), tile(R, 5)];
  doOpen(0, [per1, per2]);
  assert.equal(g.tb[0].s, 10, "okey 10 yerinde");
});
