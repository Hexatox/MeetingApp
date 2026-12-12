# PRD: Web Meeting App (Google Meet-style)

**Version:** 1.0
**Scope:** Level 1 (15/20), basic working video meeting app
**Status:** Draft

---

## 1. Overview

A responsive web app that lets users create a meeting, share a link, and talk to each other by live video and audio from the browser. The app must really work between different devices and networks. A static mock-up of the interface is not enough.

## 2. Goals and Non-Goals

### Goals
- Create a meeting and join it by link or code.
- Live video and audio between participants.
- Mic and camera on/off controls.
- Screen sharing.
- A UI that feels familiar to Google Meet users (pre-join screen, video grid, bottom control bar).

### Non-Goals (out of scope for this version)
- Virtual table, background removal, gaze correction.
- Data visualization or dashboards.
- Recording, live captions, breakout rooms.
- Accounts, login, or a database of users.
- Large meetings (target is 2 to 6 participants).
- Native mobile apps.

## 3. Target Users

| User | Need |
|---|---|
| Host | Start a meeting in one click and share the link |
| Participant | Join quickly with a link or code, without installing anything |

## 4. User Stories

| ID | As a... | I want to... | So that... |
|---|---|---|---|
| US-1 | Host | create a new meeting | I get a unique link/code to share |
| US-2 | Participant | join with a link or a code | I can enter without signing up |
| US-3 | Participant | preview my camera and mic and enter my name before joining | I know I look and sound fine |
| US-4 | Participant | see and hear everyone in the meeting | I can communicate with them |
| US-5 | Participant | mute/unmute my mic | I control when I am heard |
| US-6 | Participant | turn my camera on/off | I control when I am seen |
| US-7 | Participant | share my screen, window, or tab | I can show others my content |
| US-8 | Participant | see who is muted or has the camera off | I understand the room state |
| US-9 | Participant | leave the meeting | I can exit cleanly |
| US-10 | Host | copy the meeting link easily | I can invite others |

## 5. Functional Requirements

### FR-1 Meeting creation and joining
- **FR-1.1** "New meeting" generates a unique room code (format `abc-defg-hij`, URL-safe, not guessable).
- **FR-1.2** A user can join via `/room/<code>` or by typing the code on the home page.
- **FR-1.3** If the code does not exist or the room is full, show a clear error message.
- **FR-1.4** Room maximum is 6 participants. The 7th user sees "Room is full".

### FR-2 Pre-join screen (lobby)
- **FR-2.1** Show a local camera preview.
- **FR-2.2** Name input (required, 1 to 30 characters).
- **FR-2.3** Toggle mic and camera before joining.
- **FR-2.4** If permissions are denied, show instructions to enable them. The user can still join without camera or mic.

### FR-3 Video and audio calls
- **FR-3.1** Establish peer-to-peer WebRTC connections between all participants.
- **FR-3.2** A new participant appears for everyone within about 3 seconds of joining.
- **FR-3.3** A participant who leaves or loses connection is removed from all grids.
- **FR-3.4** Echo cancellation and noise suppression are enabled on the mic.
- **FR-3.5** Video target: 720p at 30 fps, adapting down on poor networks.

### FR-4 Media controls
- **FR-4.1** Mic toggle: stops sending audio and updates the icon for everyone.
- **FR-4.2** Camera toggle: stops sending video, and others see an avatar with the participant's initial.
- **FR-4.3** The mute/camera state of every participant is visible on their tile.
- **FR-4.4** Optional: visual speaking indicator on the active speaker's tile.

### FR-5 Screen sharing
- **FR-5.1** "Present now" starts `getDisplayMedia` and lets the user pick a screen, window, or browser tab.
- **FR-5.2** The shared screen is sent to all participants as an additional video track.
- **FR-5.3** The layout switches to a large presentation view, with participants in a small side strip.
- **FR-5.4** "Stop sharing" works from the app button and from the browser's native stop bar.
- **FR-5.5** Only one person shares at a time in this version. A second request is blocked with a message.

### FR-6 UI and layout (Meet-like)
- **FR-6.1** Pages: Home, Pre-join, Meeting room.
- **FR-6.2** Responsive video grid: 1 tile fills the screen, 2 side-by-side, 3 to 6 in an auto grid.
- **FR-6.3** Bottom control bar: mic, camera, present, participants list, leave (red button).
- **FR-6.4** Participants side panel showing names and mic/camera status.
- **FR-6.5** Top or bottom bar shows the meeting code with a copy button.
- **FR-6.6** Works on current desktop and mobile browsers. Screen sharing is hidden where unsupported (most mobile browsers).

## 6. Non-Functional Requirements

| Area | Requirement |
|---|---|
| Performance | Join-to-first-video under 5 seconds on a normal connection |
| Reliability | Calls survive brief network drops, with automatic ICE restart/reconnect |
| Security | HTTPS only (required by browser media APIs). WebRTC media is encrypted (DTLS-SRTP). Unguessable room codes |
| Compatibility | Latest Chrome, Edge, Firefox, Safari |
| Privacy | No media is stored on the server. No user data is persisted |
| Accessibility | Keyboard-operable controls and labelled buttons |

## 7. Technical Approach

### Recommended architecture: WebRTC mesh + signaling server

```
Browser A <-------- WebRTC (media, peer to peer) --------> Browser B
    \                                                       /
     \--- WebSocket (signaling: offer/answer/ICE) --- Server ---/
```

- **Frontend:** React + Vite, plain CSS or Tailwind.
- **Signaling server:** Node.js + Express + Socket.IO. It relays offers, answers, and ICE candidates, and tracks room membership in memory.
- **Media:** native browser WebRTC (`RTCPeerConnection`), no media server.
- **NAT traversal:** public STUN server for development. A TURN server (e.g. coturn, or a free tier from a hosted provider) for production, because some networks block direct connections.
- **Hosting:** any HTTPS host (Render, Railway, Fly.io, a VPS). HTTPS is mandatory for camera/mic access.

### Why mesh is acceptable here
In a mesh, every participant connects to every other participant. This is fine for 2 to 6 people and keeps the project simple, with no media server to run. It does not scale beyond that, and this is a deliberate limit of Level 1.

### Alternative
Use a hosted SFU such as LiveKit instead of writing the signaling and peer logic yourself. This is less code and scales better, but it hides the WebRTC concepts you may need to explain in your project defense.

### Signaling events

| Event | Direction | Purpose |
|---|---|---|
| `join-room` | client to server | Enter a room with name and code |
| `room-users` | server to client | Existing participants, so the newcomer starts offers |
| `user-joined` / `user-left` | server to clients | Update participant list |
| `offer` / `answer` | relayed | SDP negotiation |
| `ice-candidate` | relayed | Connectivity candidates |
| `media-state` | relayed | Mic/camera on or off |
| `screen-share-start` / `stop` | relayed | Presentation state |

### Suggested structure
```
/client
  /src/pages      Home, PreJoin, Room
  /src/components VideoTile, ControlBar, ParticipantsPanel
  /src/hooks      useMedia, usePeers, useScreenShare
/server
  index.js        Express + Socket.IO, in-memory rooms
```

## 8. Key Flows

**Create and join**
1. Host clicks "New meeting", the app generates a code, and the host goes to the pre-join screen.
2. Host enters a name, checks preview, and clicks Join.
3. Host shares the link. Guests open it, go through the same pre-join screen, and join.
4. The server tells the new guest who is already in the room. The guest creates offers to each of them, and connections are established.

**Screen sharing**
1. User clicks Present, picks a surface in the browser dialog.
2. The screen track is added to every peer connection and renegotiated.
3. Others see the presentation layout. Stopping removes the track and restores the grid.

## 9. Acceptance Criteria (maps to the 15/20 grading)

| Requirement | Pass condition |
|---|---|
| Create and join meetings | Two devices on different networks join the same room by link and by code |
| Video calls | Each side sees the other's live camera |
| Audio | Each side hears the other with no feedback echo |
| Mic/camera toggle | Toggling updates the remote side within about 1 second, in both directions |
| Screen sharing | The remote side sees the shared window clearly, and stopping restores the grid |
| Meet-like UI | Pre-join screen, tile grid, and bottom control bar are present and responsive |
| Real, not mock-up | Demo performed live between two physical devices |

## 10. Testing Plan

- **Manual:** two browsers on one machine, then two devices on different networks (one on mobile data, to exercise TURN).
- **Edge cases:** denied permissions, no camera, refreshing mid-call, a participant closing the tab suddenly, a 7th person joining, a wrong room code.
- **Browsers:** Chrome, Firefox, Safari (iOS), Edge.

## 11. Risks and Mitigations

| Risk | Mitigation |
|---|---|
| Fails across different networks (NAT) | Configure TURN early and test on mobile data |
| Camera/mic blocked on HTTP | Deploy with HTTPS from the first test. `localhost` is the only exception |
| Audio echo | Enable echo cancellation, and tell testers to use headphones in the same room |
| Screen sharing unsupported on mobile | Hide the button where `getDisplayMedia` is missing |
| Demo-day network problems | Have a mobile hotspot ready and a recorded backup video |

## 12. Milestones

| Week | Deliverable |
|---|---|
| 1 | Signaling server, room codes, 1-to-1 video and audio working |
| 2 | Multi-peer (up to 6), mic/camera toggles, participants panel |
| 3 | Screen sharing, presentation layout |
| 4 | Meet-style UI polish, responsive layout, error handling, TURN setup |
| 5 | Testing on real networks, deployment, documentation, demo rehearsal |

## 13. Future Extensions (out of scope now)

Virtual table and background removal (Level 2), SFU for large rooms (Level 3), AI gaze correction (Level 4), and the data visualization module.
