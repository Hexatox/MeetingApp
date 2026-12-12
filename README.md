# MeetLite: Web Video Meeting App

A Google Meet-style web app for video meetings, built with WebRTC. Create a room, share the link, and talk by video and audio, with mic/camera controls and screen sharing.

> Scope: Level 1 (15/20). See [PRD.md](./PRD.md) for full requirements.

## Features

- Create a meeting and join by link or room code
- Pre-join screen with camera preview and name entry
- Live video and audio between participants (2 to 6)
- Mic and camera on/off, with status visible to everyone
- Screen, window, or tab sharing
- Participants list
- Responsive, Meet-like interface

## Tech Stack

| Layer | Choice |
|---|---|
| Frontend | React + Vite |
| Signaling | Node.js, Express, Socket.IO |
| Media | Native WebRTC (peer-to-peer mesh) |
| NAT traversal | STUN (dev), TURN/coturn (production) |

## Project Structure

```
meetlite/
├── client/
│   └── src/
│       ├── pages/        Home, PreJoin, Room
│       ├── components/   VideoTile, ControlBar, ParticipantsPanel
│       └── hooks/        useMedia, usePeers, useScreenShare
├── server/
│   └── index.js          Signaling server + in-memory rooms
├── PRD.md
└── README.md
```

## Getting Started

### Requirements
- Node.js 18+
- A modern browser (Chrome, Edge, Firefox, Safari)

### Install and run

```bash
# Server
cd server
npm install
npm run dev          # http://localhost:3001

# Client (new terminal)
cd client
npm install
npm run dev          # http://localhost:5173
```

### Environment variables

`client/.env`
```
VITE_SIGNALING_URL=http://localhost:3001
VITE_STUN_URL=stun:stun.l.google.com:19302
VITE_TURN_URL=
VITE_TURN_USER=
VITE_TURN_PASS=
```

`server/.env`
```
PORT=3001
CLIENT_ORIGIN=http://localhost:5173
```

## Testing on two devices

Camera and mic only work on `localhost` or HTTPS. To test with a phone or another computer:

1. Deploy to an HTTPS host, or use a tunnel such as `ngrok http 5173`.
2. Open the link on both devices and join the same room.
3. Test once on mobile data to confirm TURN works.

## How it works

1. The browser asks for camera and mic with `getUserMedia`.
2. It connects to the signaling server over WebSocket and joins a room.
3. The server tells it who is already there. The newcomer sends an SDP offer to each one.
4. Offers, answers, and ICE candidates are relayed through the server.
5. Once connected, audio and video flow directly between browsers. The server never sees media.
6. Screen sharing adds a `getDisplayMedia` track to each peer connection and renegotiates.

## Limitations

- Mesh topology is for small rooms (up to 6). Larger meetings need an SFU such as LiveKit or mediasoup.
- Rooms live in server memory and disappear on restart.
- Screen sharing is not available on most mobile browsers.
- No accounts, chat, or recording.

## Roadmap

- [ ] Virtual table with background removal
- [ ] SFU for large meetings
- [ ] AI gaze correction
- [ ] Data visualization module

## Demo Checklist

- [ ] Create a room on device A
- [ ] Join from device B on a different network
- [ ] Show video and audio both ways
- [ ] Toggle mic and camera, verify the remote side updates
- [ ] Share a screen, then stop sharing
- [ ] A third participant joins and leaves
- [ ] Show a wrong-code error

## License

Academic project.
