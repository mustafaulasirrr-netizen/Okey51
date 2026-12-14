import { useGame, deal } from "../src/rules.js";
import { Room, Users } from "../src/worker.js";

// Taş numarası: renk 0 kırmızı, 1 mavi, 2 siyah, 3 sarı; sayı 1-13; her taştan 2 tane (kopya 0/1). Sahte okey: 52 ve 105.
export const tile = (color, num, copy = 0) => copy * 53 + color * 13 + (num - 1);
export const SAHTE = 52;

// Göstergesi belli bir el dağıt (gösterge destenin son taşı olur).
export function dealWith(g, ind) {
  useGame(g);
  const deck = [...Array(106).keys()].filter((t) => t != ind).concat(ind);
  deal(deck);
  return g;
}
export function newGame(cfg = {}) {
  return useGame({ ph: "play", p: ["A", "B", "C", "D"].map((name) => ({ name })), n: 1, tot: [0, 0, 0, 0], cfg, cats: {}, hist: [] });
}

// Durable Object'i bellekte çalıştıran küçük taklit: WebSocket'ler, depolama ve alarm.
export async function makeRoom() {
  const socks = [], store = {};
  const ctx = {
    blockConcurrencyWhile: async (f) => f(),
    storage: { get: async (k) => store[k], put: async (o) => Object.assign(store, o), setAlarm: async () => {}, deleteAlarm: async () => {} },
    getWebSockets: () => socks.filter((s) => s.readyState === 1),
  };
  const room = new Room(ctx, {});
  await new Promise((r) => setTimeout(r, 0));
  const connect = async (pid, name, fc) => {
    const ws = { readyState: 1, att: null, out: [], serializeAttachment(a) { this.att = a; }, deserializeAttachment() { return this.att; }, send(m) { this.out.push(JSON.parse(m)); }, close() { this.readyState = 3; } };
    socks.push(ws);
    await room.webSocketMessage(ws, JSON.stringify({ a: "hello", pid, name, fc }));
    return ws;
  };
  const send = async (ws, msg) => { ws.out.length = 0; await room.webSocketMessage(ws, JSON.stringify(msg)); return ws.out.find((m) => m.err)?.err; };
  const leave = async (ws) => { ws.readyState = 3; await room.webSocketClose(ws); };
  return { room, connect, send, leave, store };
}

// Profiller/arkadaşlar Durable Object'i için aynı türden taklit.
export function makeUsers() {
  const socks = [], store = {};
  const ctx = {
    acceptWebSocket: () => {},
    storage: { get: async (k) => store[k], put: async (k, v) => (typeof k == "string" ? (store[k] = v) : Object.assign(store, k)), delete: async (k) => delete store[k], list: async ({ prefix }) => new Map(Object.keys(store).filter((k) => k.startsWith(prefix)).sort().map((k) => [k, store[k]])) },
    getWebSockets: () => socks.filter((s) => s.readyState === 1),
  };
  const users = new Users(ctx, {});
  const open = async (pid, n) => {
    const ws = { readyState: 1, att: { pid: "" }, out: [], serializeAttachment(a) { this.att = a; }, deserializeAttachment() { return this.att; }, send(m) { this.out.push(JSON.parse(m)); }, close() { this.readyState = 3; } };
    socks.push(ws);
    await users.webSocketMessage(ws, JSON.stringify({ a: "hi", pid, n }));
    return ws;
  };
  const send = async (ws, msg) => { ws.out.length = 0; await users.webSocketMessage(ws, JSON.stringify(msg)); return ws.out.find((m) => m.err)?.err; };
  const last = (ws) => ws.out.filter((m) => "me" in m).at(-1);
  const close = async (ws) => { ws.readyState = 3; await users.webSocketClose(ws); };
  return { users, open, send, last, close, store };
}
