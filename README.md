# Video Meet

> Project #91 - [Manzi's 100 GitHub Projects Roadmap](https://github.com/Manzi-ol)

Small group video calls in the browser. A Node.js server does signaling only:
it keeps track of rooms and peers and relays WebRTC offers, answers and ICE
candidates. Audio and video travel directly between browsers (peer-to-peer).

## Features

- Create a room or join one from a shared link (`?room=abc123`)
- Peer list with connection state
- Offer / answer / ICE relay between peers
- Mute microphone and turn the camera on or off, with state shown to others
- Copy room link button
- Static client with no build step
- Graceful room cleanup when the last peer leaves

## How it works

1. The browser opens a WebSocket to `/ws` and sends `join` with a room and name.
2. The server returns the peer id, the current peer list, and broadcasts
   `peer-joined` to everyone else in the room.
3. For every existing peer the new client creates an `RTCPeerConnection`, an
   offer, and sends it to the server as a `signal` message addressed to that
   peer. The server validates that both peers share a room and forwards it.
4. Answers and ICE candidates take the same relay path.
5. Media never goes through the server. A public STUN server is configured as a
   runtime enhancement for NAT traversal; on the same network calls also work
   without it, and no TURN relay is included.

The server is intentionally not a media server: it cannot record or inspect
calls, and calls with restrictive NATs may fail without a TURN server.

## Install and run

```bash
npm install
npm start
```

Open http://localhost:3000, create a room, then open the copied link in another
tab or on another device.

## Test

```bash
npm test
```

The tests import the server factory, listen on port 0, connect real `ws`
clients, check room lifecycle and signaling routing, and close everything in
teardown. No camera or network access is required.

## Layout

| File | Purpose |
|------|---------|
| `server.mjs` | HTTP static server, WebSocket signaling, start entry |
| `lib/rooms.mjs` | Room and peer registry with validation |
| `public/index.html` | Lobby and call UI |
| `public/app.js` | WebRTC client logic |
| `public/style.css` | Dark responsive styles |
| `tests/signaling.test.mjs` | Room and signaling tests |

## Configuration

| Variable | Default | Purpose |
|----------|---------|---------|
| `PORT` | `3000` | HTTP and WebSocket port |
| `STUN_URL` | `stun:stun.l.google.com:19302` | Injected into the client config |

## Roadmap

Project #91 of [Manzi's 100 Projects](https://github.com/Manzi-ol) - Phase 5: Flagship.

## Deploy

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/Manzi-ol/video-meet)

The repo ships a `render.yaml` blueprint, a `Procfile`, and a `Dockerfile`, so it can run on any container host:

```bash
docker build -t video-meet .
docker run -p 3000:3000 -e PORT=3000 video-meet
```
