// Signaling server. Project #91 - Manzi's 100 GitHub Projects Roadmap.
import http from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { WebSocketServer } from "ws";
import { RoomStore, canRelay, normalizeName, normalizeRoom } from "./lib/rooms.mjs";

const PUBLIC_DIR = fileURLToPath(new URL("./public/", import.meta.url));
const STUN_URL = process.env.STUN_URL || "stun:stun.l.google.com:19302";
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon"
};

async function serveStatic(req, res) {
  const url = new URL(req.url, "http://localhost");
  let pathname = url.pathname === "/" ? "/index.html" : url.pathname;
  if (pathname === "/config.js") {
    res.writeHead(200, { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "no-store" });
    res.end("window.MEET_CONFIG = " + JSON.stringify({ stun: STUN_URL }) + ";");
    return;
  }
  const safe = normalize(pathname).replace(/^(\.\.[/\\])+/, "");
  const file = join(PUBLIC_DIR, safe);
  if (!file.startsWith(PUBLIC_DIR)) {
    res.writeHead(403).end("Forbidden");
    return;
  }
  try {
    const body = await readFile(file);
    res.writeHead(200, { "Content-Type": MIME[extname(file)] || "application/octet-stream" });
    res.end(body);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain" }).end("Not found");
  }
}

export async function createMeetServer({ port = 0, host = "127.0.0.1" } = {}) {
  const store = new RoomStore();
  let nextPeer = 1;

  const httpServer = http.createServer((req, res) => {
    if (req.url === "/health") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, rooms: store.roomCount() }));
      return;
    }
    serveStatic(req, res);
  });

  const wss = new WebSocketServer({ server: httpServer, path: "/ws" });

  function send(ws, message) {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(message));
  }

  wss.on("connection", (ws) => {
    const peer = { id: "p" + nextPeer++, room: null, name: "Guest" };
    ws.on("message", (raw) => {
      let msg;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        send(ws, { type: "error", error: "invalid json" });
        return;
      }
      if (!msg || typeof msg.type !== "string") {
        send(ws, { type: "error", error: "missing type" });
        return;
      }

      if (msg.type === "join") {
        if (peer.room) {
          send(ws, { type: "error", error: "already joined" });
          return;
        }
        const room = normalizeRoom(msg.room);
        const name = normalizeName(msg.name) || peer.name;
        if (!room) {
          send(ws, { type: "error", error: "room must be 3-32 letters, numbers or dashes" });
          return;
        }
        try {
          const peers = store.join(room, { id: peer.id, name });
          peer.room = room;
          peer.name = name;
          ws.room = room;
          send(ws, { type: "joined", peerId: peer.id, room, name, peers });
          for (const other of peers) {
            if (other.id === peer.id) continue;
            const otherSocket = [...wss.clients].find((c) => c.peerId === other.id);
            if (otherSocket) send(otherSocket, { type: "peer-joined", peer: { id: peer.id, name } });
          }
        } catch (error) {
          send(ws, { type: "error", error: error.message });
        }
        return;
      }

      if (!peer.room) {
        send(ws, { type: "error", error: "join a room first" });
        return;
      }

      if (["offer", "answer", "ice"].includes(msg.type)) {
        const to = String(msg.to || "");
        if (!canRelay(store, peer.room, peer.id, to)) {
          send(ws, { type: "error", error: "target peer not in room" });
          return;
        }
        const target = [...wss.clients].find((c) => c.peerId === to);
        if (target) send(target, { type: "signal", from: peer.id, kind: msg.type, data: msg.data });
        return;
      }

      if (msg.type === "state") {
        const state = store.updateState(peer.room, peer.id, {
          muted: msg.muted,
          camera: msg.camera
        });
        if (state) {
          for (const client of wss.clients) {
            if (client.room === peer.room && client.peerId !== peer.id) {
              send(client, { type: "peer-state", peer: state });
            }
          }
        }
        return;
      }

      if (msg.type === "leave") {
        leaveRoom(ws, peer);
        return;
      }

      send(ws, { type: "error", error: "unknown type" });
    });

    ws.peerId = peer.id;
    ws.on("close", () => leaveRoom(ws, peer));
  });

  function leaveRoom(ws, peer) {
    if (!peer.room) return;
    const room = peer.room;
    store.leave(room, peer.id);
    for (const client of wss.clients) {
      if (client !== ws && client.room === room) {
        send(client, { type: "peer-left", peerId: peer.id });
      }
    }
    peer.room = null;
    ws.room = null;
  }

  await new Promise((resolve) => httpServer.listen(port, host, resolve));
  const actualPort = httpServer.address().port;

  return {
    httpServer,
    wss,
    store,
    port: actualPort,
    url: "http://" + host + ":" + actualPort,
    async close() {
      for (const client of wss.clients) client.terminate();
      await new Promise((resolve) => wss.close(resolve));
      await new Promise((resolve) => httpServer.close(resolve));
    }
  };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const port = Number(process.env.PORT) || 3000;
  const server = await createMeetServer({ port, host: "0.0.0.0" });
  console.log("Video Meet listening on http://localhost:" + server.port);
}