import test from "node:test";
import assert from "node:assert/strict";
import { WebSocket } from "ws";
import { createMeetServer } from "../server.mjs";
import { RoomStore, normalizeRoom, canRelay } from "../lib/rooms.mjs";

function openClient(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.inbox = [];
    ws.on("message", (raw) => ws.inbox.push(JSON.parse(String(raw))));
    ws.on("open", () => resolve(ws));
    ws.on("error", reject);
  });
}

function waitFor(ws, type, timeout = 2000) {
  const found = ws.inbox.find((m) => m.type === type);
  if (found) return Promise.resolve(found);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout waiting for " + type)), timeout);
    const onMessage = (raw) => {
      const msg = JSON.parse(String(raw));
      if (msg.type === type) {
        clearTimeout(timer);
        ws.off("message", onMessage);
        resolve(msg);
      }
    };
    ws.on("message", onMessage);
  });
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test("room normalization", () => {
  assert.equal(normalizeRoom("Team-Standup"), "team-standup");
  assert.equal(normalizeRoom("ab"), null);
  assert.equal(normalizeRoom("bad room!"), null);
  assert.equal(normalizeRoom("ok-room-1"), "ok-room-1");
});

test("room store lifecycle", () => {
  const store = new RoomStore();
  store.join("alpha", { id: "p1", name: "A" });
  store.join("alpha", { id: "p2", name: "B" });
  assert.equal(store.peers("alpha").length, 2);
  assert.ok(canRelay(store, "alpha", "p1", "p2"));
  assert.ok(!canRelay(store, "alpha", "p1", "p9"));
  assert.ok(!canRelay(store, "alpha", "p1", "p1"));
  store.leave("alpha", "p1");
  store.leave("alpha", "p2");
  assert.equal(store.roomCount(), 0);
});

test("room store enforces max peers", () => {
  const store = new RoomStore({ maxPeers: 1 });
  store.join("tiny", { id: "p1", name: "A" });
  assert.throws(() => store.join("tiny", { id: "p2", name: "B" }), /full/);
});

test("signaling server relays join, offer, state and leave", async (t) => {
  const server = await createMeetServer({ port: 0 });
  t.after(async () => server.close());
  const base = server.url.replace("http://", "ws://") + "/ws";

  const a = await openClient(base);
  a.send(JSON.stringify({ type: "join", room: "demo", name: "Alice" }));
  const joined = await waitFor(a, "joined");
  assert.equal(joined.room, "demo");
  assert.equal(joined.peers.length, 1);

  const b = await openClient(base);
  b.send(JSON.stringify({ type: "join", room: "demo", name: "Bob" }));
  const bJoined = await waitFor(b, "joined");
  assert.equal(bJoined.peers.length, 2);
  const peerJoined = await waitFor(a, "peer-joined");
  assert.equal(peerJoined.peer.name, "Bob");

  b.send(JSON.stringify({ type: "offer", to: joined.peerId, data: { sdp: "fake" } }));
  const signal = await waitFor(a, "signal");
  assert.equal(signal.kind, "offer");
  assert.equal(signal.from, bJoined.peerId);

  b.send(JSON.stringify({ type: "state", muted: true, camera: false }));
  const state = await waitFor(a, "peer-state");
  assert.equal(state.peer.muted, true);
  assert.equal(state.peer.camera, false);

  b.send(JSON.stringify({ type: "offer", to: "ghost", data: {} }));
  const error = await waitFor(b, "error");
  assert.match(error.error, /not in room/);

  b.close();
  const left = await waitFor(a, "peer-left");
  assert.equal(left.peerId, bJoined.peerId);

  a.close();
  await sleep(50);
  assert.equal(server.store.roomCount(), 0);
});

test("rejects messages before joining a room", async (t) => {
  const server = await createMeetServer({ port: 0 });
  t.after(async () => server.close());
  const ws = await openClient(server.url.replace("http://", "ws://") + "/ws");
  ws.send(JSON.stringify({ type: "offer", to: "p1", data: {} }));
  const error = await waitFor(ws, "error");
  assert.match(error.error, /join a room first/);
  ws.close();
});

test("health endpoint reports open rooms", async (t) => {
  const server = await createMeetServer({ port: 0 });
  t.after(async () => server.close());
  const res = await fetch(server.url + "/health");
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.rooms, 0);
});