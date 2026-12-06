// WebRTC client. Project #91 - Manzi's 100 GitHub Projects Roadmap.
const $ = (id) => document.getElementById(id);
const lobby = $("lobby");
const call = $("call");
const videos = $("videos");
const statusEl = $("status");
const config = window.MEET_CONFIG || {};

let socket = null;
let localStream = null;
let selfId = null;
let room = null;
let name = null;
const peers = new Map();
const pendingIce = new Map();

const rtcConfig = { iceServers: config.stun ? [{ urls: config.stun }] : [] };

function setStatus(text) {
  statusEl.textContent = text;
}

function roomFromUrl() {
  return new URLSearchParams(location.search).get("room") || "";
}

function showCall() {
  lobby.classList.add("hidden");
  call.classList.remove("hidden");
  $("room-title").textContent = "Room " + room;
  updateCount();
}

function updateCount() {
  const count = peers.size + 1;
  $("peer-count").textContent = count + (count === 1 ? " participant" : " participants");
}

function addVideo(peerId, label, stream, muted) {
  let card = document.getElementById("card-" + peerId);
  if (!card) {
    card = document.createElement("div");
    card.className = "video-card";
    card.id = "card-" + peerId;
    card.innerHTML = '<video autoplay playsinline></video><div class="video-label"><span></span><em></em></div>';
    videos.appendChild(card);
  }
  const video = card.querySelector("video");
  if (stream && video.srcObject !== stream) video.srcObject = stream;
  video.muted = Boolean(muted);
  card.querySelector(".video-label span").textContent = label;
  return card;
}

function removeVideo(peerId) {
  document.getElementById("card-" + peerId)?.remove();
}

function ensurePeer(peerId, label) {
  if (peers.has(peerId)) return peers.get(peerId);
  const pc = new RTCPeerConnection(rtcConfig);
  const entry = { pc, label, stream: new MediaStream(), polite: selfId > peerId };
  peers.set(peerId, entry);

  for (const track of localStream.getTracks()) pc.addTrack(track, localStream);

  pc.onicecandidate = (event) => {
    if (event.candidate) {
      send({ type: "ice", to: peerId, data: event.candidate });
    }
  };
  pc.ontrack = (event) => {
    entry.stream.addTrack(event.track);
    addVideo(peerId, label, entry.stream, false);
  };
  pc.onconnectionstatechange = () => {
    setStatus("Peer " + label + ": " + pc.connectionState);
    if (pc.connectionState === "failed" || pc.connectionState === "closed") {
      removeVideo(peerId);
      peers.delete(peerId);
      updateCount();
    }
  };
  addVideo(peerId, label, entry.stream, false);
  flushIce(peerId, pc);
  return entry;
}

function flushIce(peerId, pc) {
  const queued = pendingIce.get(peerId) || [];
  pendingIce.delete(peerId);
  for (const candidate of queued) pc.addIceCandidate(candidate).catch(() => {});
}

async function makeOffer(peerId) {
  const entry = ensurePeer(peerId, peers.get(peerId)?.label || "Peer");
  if (!entry) return;
  const offer = await entry.pc.createOffer();
  await entry.pc.setLocalDescription(offer);
  send({ type: "offer", to: peerId, data: offer });
}

function send(message) {
  if (socket && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
}

async function handleSignal(from, kind, data) {
  const entry = ensurePeer(from, peers.get(from)?.label || "Peer");
  const pc = entry.pc;
  try {
    if (kind === "offer") {
      await pc.setRemoteDescription(data);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      send({ type: "answer", to: from, data: answer });
      flushIce(from, pc);
    } else if (kind === "answer") {
      await pc.setRemoteDescription(data);
      flushIce(from, pc);
    } else if (kind === "ice") {
      if (pc.remoteDescription) await pc.addIceCandidate(data);
      else {
        const queue = pendingIce.get(from) || [];
        queue.push(data);
        pendingIce.set(from, queue);
      }
    }
  } catch (error) {
    setStatus("Signal error: " + error.message);
  }
}

function connect() {
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  socket = new WebSocket(proto + "//" + location.host + "/ws");

  socket.addEventListener("open", () => {
    send({ type: "join", room, name });
  });

  socket.addEventListener("message", async (event) => {
    const msg = JSON.parse(event.data);
    if (msg.type === "joined") {
      selfId = msg.peerId;
      addVideo("self", name + " (you)", localStream, true);
      for (const peer of msg.peers) {
        if (peer.id === selfId) continue;
        peers.set(peer.id, null);
        ensurePeer(peer.id, peer.name);
        await makeOffer(peer.id);
      }
      setStatus("Connected. Media is peer-to-peer.");
      showCall();
    } else if (msg.type === "peer-joined") {
      ensurePeer(msg.peer.id, msg.peer.name);
      updateCount();
    } else if (msg.type === "signal") {
      await handleSignal(msg.from, msg.kind, msg.data);
    } else if (msg.type === "peer-state") {
      const card = document.getElementById("card-" + msg.peer.id);
      if (card) {
        card.querySelector("em").textContent =
          (msg.peer.muted ? "muted" : "") + (msg.peer.camera ? "" : " camera off");
      }
    } else if (msg.type === "peer-left") {
      peers.get(msg.peerId)?.pc.close();
      peers.delete(msg.peerId);
      removeVideo(msg.peerId);
      updateCount();
    } else if (msg.type === "error") {
      setStatus("Server: " + msg.error);
    }
  });

  socket.addEventListener("close", () => {
    setStatus("Disconnected.");
  });
}

async function startMedia() {
  try {
    localStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
  } catch {
    localStream = new MediaStream();
    setStatus("Camera and microphone unavailable. You can still watch and listen.");
  }
}

$("join-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  name = $("name").value.trim() || "Guest";
  room = ($("room").value.trim() || "main-room").toLowerCase();
  if (!/^[a-z0-9-]{3,32}$/.test(room)) {
    alert("Room codes use 3-32 letters, numbers or dashes.");
    return;
  }
  history.replaceState(null, "", "?room=" + encodeURIComponent(room));
  await startMedia();
  connect();
});

$("copy-link").addEventListener("click", async () => {
  const link = location.origin + "/?room=" + encodeURIComponent(room);
  try {
    await navigator.clipboard.writeText(link);
    $("copy-note").textContent = "Link copied: " + link;
  } catch {
    $("copy-note").textContent = "Copy this link: " + link;
  }
});

$("mute").addEventListener("click", (event) => {
  const track = localStream.getAudioTracks()[0];
  if (!track) return;
  track.enabled = !track.enabled;
  event.currentTarget.textContent = track.enabled ? "Mute" : "Unmute";
  send({ type: "state", muted: !track.enabled, camera: localStream.getVideoTracks()[0]?.enabled !== false });
});

$("camera").addEventListener("click", (event) => {
  const track = localStream.getVideoTracks()[0];
  if (!track) return;
  track.enabled = !track.enabled;
  event.currentTarget.textContent = track.enabled ? "Camera off" : "Camera on";
  send({ type: "state", muted: localStream.getAudioTracks()[0]?.enabled === false, camera: track.enabled });
  addVideo("self", name + " (you)", localStream, true);
});

$("leave").addEventListener("click", () => {
  send({ type: "leave" });
  for (const entry of peers.values()) entry?.pc.close();
  peers.clear();
  localStream?.getTracks().forEach((track) => track.stop());
  socket?.close();
  location.href = "/";
});

const initialRoom = roomFromUrl();
if (initialRoom) $("room").value = initialRoom;
$("name").focus();