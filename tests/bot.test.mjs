import { test } from "node:test";
import assert from "node:assert/strict";
import { useGame, deal, botMove, bestSplit, pickDiscard } from "../src/rules.js";
import { tile, dealWith, newGame } from "./helpers.mjs";

const RED = 0, BLUE = 1, BLACK = 2, YELLOW = 3;
// Gösterge kırmızı 1 → okey kırmızı 2.
const setup = () => { const g = newGame(); dealWith(g, tile(RED, 1)); return g; };
const OKEY = tile(RED, 2), OKEY2 = tile(RED, 2, 1);

test("bot eldeki en iyi per dizilimini okeyle birlikte bulur", () => {
  setup();
  const h = [tile(BLUE, 3), tile(BLUE, 4), tile(BLUE, 5), tile(BLACK, 7), tile(YELLOW, 7), OKEY, tile(RED, 11), tile(BLACK, 1)];
  const sp = bestSplit(h, "n");
  assert.equal(sp.c, 6, "mavi 3-4-5 ve okeyli 7'ler");
  assert.deepEqual(sp.left.sort(), [tile(RED, 11), tile(BLACK, 1)].sort());
});

test("bot yeterli değeri varsa açar", () => {
  const g = setup(), i = g.t;
  g.h[i] = [tile(BLUE, 10), tile(BLUE, 11), tile(BLUE, 12), tile(BLUE, 13), tile(BLACK, 9), tile(YELLOW, 9), tile(RED, 9),
    tile(BLACK, 1), tile(YELLOW, 4), tile(RED, 6), tile(BLACK, 12), tile(YELLOW, 1), tile(RED, 13), tile(BLACK, 3)];
  g.d = 0; g.pile.push(tile(YELLOW, 6, 1));
  botMove(i);
  assert.equal(g.o[i], "s", "düz açtı");
  assert.equal(g.tb.filter((p) => p.o == i).length, 2);
});

test("bot işlek taş atmaz", () => {
  const g = setup(), i = g.t, o = (i + 2) % 4;
  g.tb = [{ o, t: "s", a: [tile(BLUE, 3), tile(BLUE, 4), tile(BLUE, 5)] }]; g.o[o] = "s";
  g.h[i] = [tile(BLUE, 6), tile(BLACK, 8), tile(BLACK, 9), tile(YELLOW, 1), tile(YELLOW, 2), tile(RED, 12), tile(RED, 13)];
  g.d = 1;
  assert.notEqual(pickDiscard(i), tile(BLUE, 6));
  const before = g.pen[i]; botMove(i);
  assert.equal(g.pen[i], before, "ceza yemedi");
});

test("bot açmasını sağlayacaksa soldaki atığı alır", () => {
  const g = setup(), i = g.t, q = (i + 3) % 4;
  g.h[i] = [tile(BLUE, 10), tile(BLUE, 11), tile(BLUE, 13), tile(BLACK, 9), tile(YELLOW, 9), tile(RED, 9), tile(BLACK, 6), tile(YELLOW, 12), tile(RED, 4),
    tile(BLACK, 1), tile(YELLOW, 4), tile(RED, 6), tile(BLACK, 3), tile(YELLOW, 2)];
  g.ds[q] = [tile(BLUE, 12, 1)]; g.d = 0;
  const pile = g.pile.length;
  botMove(i);
  assert.equal(g.pile.length, pile, "desteden çekmedi");
  assert.equal(g.o[i], "s");
  assert.ok(g.tb.some((p) => p.a.includes(tile(BLUE, 12, 1))), "alınan taş perde");
});

test("bot açtıktan sonra perlerini koyup bitirir", () => {
  const g = setup(), i = g.t;
  g.o[i] = "s"; g.tb = [{ o: i, t: "s", a: [tile(BLACK, 1), tile(BLACK, 2), tile(BLACK, 3)] }];
  g.h[i] = [tile(YELLOW, 5), tile(YELLOW, 6), tile(YELLOW, 7), tile(BLACK, 4)];
  g.d = 0; g.pile.push(tile(BLUE, 13));
  botMove(i);
  assert.equal(g.hist.at(-1).w, i, "eli bitirdi");
});

test("bot elden bitebiliyorsa barajı beklemeden açıp biter", () => {
  const g = setup(), i = g.t;
  g.h[i] = [tile(BLUE, 1), tile(BLUE, 3), tile(BLUE, 4), tile(BLACK, 1), tile(BLACK, 2), tile(BLACK, 3), tile(YELLOW, 1), tile(YELLOW, 2), tile(YELLOW, 3),
    tile(BLUE, 5), tile(BLUE, 6), tile(RED, 3), tile(RED, 4), tile(RED, 5)];
  g.d = 0; g.pile.push(tile(BLUE, 2));
  botMove(i);
  assert.equal(g.sm && g.sm.w, g.p[i].name, "bot bitirdi");
});

test("bot açarken okeyi boşa 4. taş yapmaz, barajı en az okeyle geçer", () => {
  const g = setup(), i = g.t;
  g.tS = 16; // en az 16 yan 1
  g.h[i] = [tile(BLUE, 12), tile(YELLOW, 12), OKEY, OKEY2, tile(BLUE, 5), tile(BLACK, 5), tile(YELLOW, 5),
    tile(BLACK, 1), tile(YELLOW, 4), tile(RED, 7), tile(BLACK, 10), tile(BLUE, 9), tile(YELLOW, 13), tile(RED, 11), tile(BLUE, 2)];
  g.d = 1;
  botMove(i);
  assert.equal(g.o[i], "s", "açtı");
  const laid = g.tb.filter((p) => p.o == i).flatMap((p) => p.a);
  // Okeysiz yalnız 5'ler (5) var; tek okeyle 12-12-okey (12) eklenince 17 olur ve barajı geçer. İkinci okey 4. taş yapılmaz, elde kalır.
  assert.equal(laid.filter((t) => t == OKEY || t == OKEY2).length, 1, "yalnızca bir okey kullandı");
  assert.ok(g.h[i].includes(OKEY) || g.h[i].includes(OKEY2), "diğer okey elde");
});

test("açmış bot okeyi yalnızca yeni per kurmak için kullanır", () => {
  const g = setup(), i = g.t;
  g.o[i] = "s"; g.tb = [{ o: i, t: "s", a: [tile(BLUE, 3), tile(BLUE, 4), tile(BLUE, 5)] }];
  // 7'ler üçlü per; okeyi 4. 7 yapmak boşa. Kırmızı 10-11 + okey yeni per olur.
  g.h[i] = [tile(BLUE, 7), tile(BLACK, 7), tile(YELLOW, 7), OKEY, tile(RED, 10), tile(RED, 11), tile(BLACK, 1), tile(YELLOW, 13)];
  g.d = 1;
  botMove(i);
  const mine = g.tb.filter((p) => p.o == i && p.a.length >= 3).map((p) => p.a);
  assert.ok(!mine.some((a) => a.length == 4 && a.includes(OKEY) && a.some((t) => t == tile(BLUE, 7))), "okey 7'lere 4. taş olmadı");
  assert.ok(mine.some((a) => a.includes(OKEY) && a.includes(tile(RED, 10)) && a.includes(tile(RED, 11))), "okey kırmızı 10-11 ile yeni per kurdu");
});

test("rakip bitmek üzereyken açmış bot okeyi elde tutmaz, masaya işler", () => {
  const g = setup(), i = g.t, o = (i + 1) % 4;
  g.o[i] = "s"; g.o[o] = "s";
  g.tb = [{ o: i, t: "s", a: [tile(BLUE, 3), tile(BLUE, 4), tile(BLUE, 5)] }, { o, t: "s", a: [tile(BLACK, 9), tile(YELLOW, 9), tile(BLUE, 9)] }];
  g.h[o] = [tile(RED, 13), tile(BLACK, 12)]; // rakibin elinde 2 taş kaldı
  g.h[i] = [OKEY, tile(BLACK, 1), tile(YELLOW, 4), tile(RED, 7)];
  g.d = 1;
  botMove(i);
  assert.ok(!g.h[i].includes(OKEY), "okey elde kalmadı (elde 25 sayılırdı)");
});
