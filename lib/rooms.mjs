// Room and peer registry. Project #91 - Manzi's 100 GitHub Projects Roadmap.

const ROOM_RE = /^[a-z0-9-]{3,32}$/i;
const MAX_PEERS = 8;

export function normalizeRoom(value) {
  const room = String(value || "").trim().toLowerCase();
  return ROOM_RE.test(room) ? room : null;
}

export function normalizeName(value) {
  const name = String(value || "").trim().replace(/\s+/g, " ");
  if (!name) return null;
  return name.slice(0, 40);
}

export class RoomStore {
  constructor({ maxPeers = MAX_PEERS } = {}) {
    this.maxPeers = maxPeers;
    this.rooms = new Map();
  }

  join(room, peer) {
    if (!this.rooms.has(room)) {
      this.rooms.set(room, new Map());
    }
    const peers = this.rooms.get(room);
    if (peers.size >= this.maxPeers) {
      throw new Error("room is full");
    }
    if ([...peers.values()].some((p) => p.id === peer.id)) {
      throw new Error("peer already joined");
    }
    peers.set(peer.id, {
      id: peer.id,
      name: peer.name,
      muted: false,
      camera: true,
      joinedAt: Date.now()
    });
    return this.peers(room);
  }

  peers(room) {
    const peers = this.rooms.get(room);
    return peers ? [...peers.values()] : [];
  }

  has(room, peerId) {
    return Boolean(this.rooms.get(room)?.has(peerId));
  }

  updateState(room, peerId, patch) {
    const peer = this.rooms.get(room)?.get(peerId);
    if (!peer) return null;
    if (typeof patch.muted === "boolean") peer.muted = patch.muted;
    if (typeof patch.camera === "boolean") peer.camera = patch.camera;
    return { ...peer };
  }

  leave(room, peerId) {
    const peers = this.rooms.get(room);
    if (!peers) return false;
    const removed = peers.delete(peerId);
    if (peers.size === 0) this.rooms.delete(room);
    return removed;
  }

  roomCount() {
    return this.rooms.size;
  }
}

export function canRelay(store, room, fromId, toId) {
  return store.has(room, fromId) && store.has(room, toId) && fromId !== toId;
}