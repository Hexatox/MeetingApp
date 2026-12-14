# Loomis architecture and delivery plan

## Current baseline

This repository is an existing meeting MVP, not a greenfield project. The client is React 19 + Vite + TypeScript, with React Router, native WebRTC hooks, Socket.IO, LiveKit client support, and MediaPipe Selfie Segmentation. The server is Node.js ESM + Express + Socket.IO; it keeps rooms and participants in process memory and exposes room, health, and optional LiveKit-token endpoints. Google sign-in is optional/configuration-dependent. The app already includes chat, host admission controls, screen sharing, and a virtual-room background effect. `vercel.json` routes `/api/*` and `/socket.io/*` to the server service and all other paths to the Vite client.

The current mesh mode is intentionally limited to six participants. LiveKit token issuance exists, but the actual room transport must be selected/configured consistently in client and server before it can be treated as the production SFU path. Room metadata disappears on restart; the current app has no durable account database or history.

## Functional and quality requirements

### Functional

- Create meetings with unguessable codes; join by URL or code through a pre-join device/name screen.
- Support camera/microphone controls, multi-participant media, screen share, chat, participant status, host admission, and clean leave/reconnection flows.
- Provide standard, speaker, sidebar, and virtual-table layouts; process camera background effects locally and fall back cleanly when unsupported.
- Import CSV/JSON (then XLSX), inspect/clean datasets, create and export charts, and share dashboard state during a meeting.
- Add authenticated profiles/history/settings and role-aware host/co-host/participant authorization when moving beyond the current demo identity model.

### Non-functional

- HTTPS/WSS for media and signaling; least-privilege authorization on every room operation; no media persistence by default.
- Responsive, keyboard-operable UI with explicit loading, empty, permission-denied, and reconnect states.
- Small-room mesh only as a bounded development/demo mode. Use an SFU for production multi-user media, plus TURN for restrictive networks.
- Validate and limit API payloads, rate-limit room creation/auth endpoints, avoid logging credentials, and use durable/shared state before horizontal server scaling.
- Keep AI inference on-device where possible, throttle it, expose resource-aware fallback, and never present gaze correction as reliable until validated.

## Target architecture

```text
React/Vite SPA
  ├─ REST (JSON) ──> Express API ──> PostgreSQL (Prisma)
  ├─ Socket.IO (presence/chat/dashboard events) ──> realtime gateway
  ├─ WebRTC media ──> LiveKit SFU ──> participants
  └─ local media pipeline (MediaPipe segmentation; experimental gaze module)
                         │
               Redis adapter / ephemeral coordination
```

### Technology choices

- **Web:** retain React + Vite + TypeScript and the existing component/hooks structure; use React Router already installed. Add TanStack Query for API cache/server state and a small Zustand store only for cross-page transient UI if needed. Keep UI styling consistent with the current CSS token system; introduce a component library only when it reduces repeated accessible primitives.
- **API:** retain Express initially to avoid a risky rewrite; define validated route/service boundaries (Zod or equivalent). Keep REST for durable resources and Socket.IO for events. TypeScript the server incrementally rather than replacing stable runtime code in the first pass.
- **Media:** make LiveKit the production transport/SFU. Keep current mesh only behind an explicit small-room development mode while the LiveKit path is completed and exercised. Do not proxy media through Express. Configure TURN through the selected SFU/provider and document direct WebRTC fallback limits.
- **Persistence:** PostgreSQL with Prisma for users, meetings, memberships, and dashboards. Redis is for Socket.IO horizontal fanout, presence/short-lived coordination, and rate limiting—not the source of durable meeting history.
- **Visualization:** PapaParse for CSV, SheetJS for XLSX when enabled, schema/type inference with user confirmation, and ECharts for interactive chart variety. Keep parsing in a worker for large files and impose file/row limits.
- **AI:** retain MediaPipe segmentation as a local optional effect. Treat gaze correction as an experimental, opt-in local pipeline with explicit capability and quality checks; do not claim photorealistic correction or send camera frames to a server by default.

### Module boundaries

```text
client/src/{app,routes,features/{auth,meetings,room,chat,datasets,dashboards},components,hooks,lib,styles}
server/src/{api,auth,meetings,realtime,media,dashboards,db,config}
server/prisma/{schema.prisma,migrations}
docs/{architecture,api,operations,testing}
```

Features own user workflows and call typed API/realtime adapters. Shared components are presentational and accessible. Meeting media adapters expose a common interface so mesh can be removed after the SFU migration without rewriting room UI. The API owns authorization and durable data; realtime events carry validated deltas, not authoritative permissions.

## Initial relational schema

| Entity | Important fields and relationships |
|---|---|
| `User` | `id` (UUID), `provider`, `providerSubject` (unique), `email` (unique), `displayName`, `avatarUrl`, timestamps |
| `Meeting` | `id`, `code` (unique random slug), `hostUserId`, `title`, `status`, `admissionMode`, `createdAt`, `startedAt`, `endedAt`, optional `expiresAt` |
| `MeetingMembership` | `meetingId`, `userId`, `role` (`host/cohost/participant`), `joinedAt`, `leftAt`; unique active membership policy enforced in service |
| `Dashboard` | `id`, `ownerUserId`, `title`, `visibility`, timestamps |
| `Dataset` | `id`, `ownerUserId`, `dashboardId`, `name`, `mediaType`, `schemaJson`, storage reference or bounded normalized rows, timestamps; raw uploads are not public |
| `Chart` | `id`, `dashboardId`, `datasetId`, `kind`, `configJson`, `positionJson`, timestamps |
| `DashboardCollaborator` | `dashboardId`, `userId`, `role`, unique pair |
| `MeetingDashboard` | `meetingId`, `dashboardId`, `sharedByUserId`, `sharedAt`, `isActive` |

Socket IDs, media state, waiting-room requests, and active presenter state remain ephemeral and should not be persisted as account data. Store dataset files in private object storage if file size/retention requires it; PostgreSQL stores metadata and access policy. Add audit events only for security-sensitive administrative operations, not media content.

## API and event contract

REST v1 (all protected routes validate the authenticated user and authorize membership/role):

| Method and path | Purpose |
|---|---|
| `GET /api/health` | Liveness/readiness metadata (no secrets) |
| `POST /api/auth/session` / `DELETE /api/auth/session` | Exchange/clear provider identity for an app session; use secure, HttpOnly cookies in production |
| `GET /api/me`, `PATCH /api/me` | Profile read/update |
| `POST /api/rooms`, `GET /api/rooms/:code` | Create meeting / retrieve joinable summary |
| `POST /api/rooms/:code/join-token` | Authorize membership and issue short-lived LiveKit token |
| `POST /api/rooms/:code/end`, `PATCH /api/rooms/:code` | Host-only lifecycle/admission changes |
| `GET /api/me/meetings` | Paginated meeting history |
| `POST /api/datasets`, `GET /api/datasets/:id`, `DELETE /api/datasets/:id` | Dataset metadata/import lifecycle |
| `POST /api/dashboards`, `GET /api/dashboards/:id`, `PATCH /api/dashboards/:id` | Dashboard CRUD and access-controlled config |
| `POST /api/dashboards/:id/share` | Grant/revoke collaborator or meeting share |

Socket.IO namespaces/rooms are authenticated and scoped by server-verified membership. Keep existing signaling event names during transition (`join-room`, `room-users`, `user-joined`, `user-left`, `offer`, `answer`, `ice-candidate`, `media-state`, `chat-message`, `screen-share-start/stop`, admission events). For the SFU path, media negotiation is owned by LiveKit; Socket.IO remains for presence, chat, admission, and dashboard collaboration. Add versioned events `dashboard:join`, `dashboard:state`, `dashboard:patch`, and `dashboard:cursor`; validate payload shape, size, ordering/version, and permissions. Use acknowledgements with stable error codes and idempotent join/leave operations.

## Risks and bottlenecks

- **Mesh bandwidth/CPU grows with peers:** cap demo rooms, finish the SFU client path, and test on real devices before marketing scale.
- **Serverless WebSockets and in-memory state:** Vercel routing alone does not make Socket.IO durable or multi-instance safe. Confirm deployment platform support for long-lived upgrades; otherwise host realtime separately. Add Redis adapter and shared persistence before multiple replicas.
- **TURN and network variability:** configure/measure TURN relay use, ICE restart, reconnect, and mobile data; STUN-only demos do not prove production connectivity.
- **Identity/security:** client-decoded Google claims are not trusted. Verify credentials server-side, use secure sessions, bind roles to persisted membership, and protect token endpoints from room-code-only access.
- **AI performance/accessibility:** segmentation/gaze costs vary by device and lighting; throttle, expose an off switch, and fall back to raw camera. Gaze redirection may distort faces and needs consent and quality evaluation.
- **Dataset privacy/scale:** constrain upload type/size, parse in workers, escape exported content, enforce ownership, and decide retention/deletion before enabling uploads.
- **Collaborative conflict:** define dashboard document versioning and deterministic patch semantics; use server-authoritative revisions and reconnect resync.

## Phased roadmap and acceptance criteria

| Phase | Delivery | Measurable exit criteria |
|---|---|---|
| 1. Foundation | Preserve current app; establish typed module boundaries, environment validation, auth/session approach, database migration baseline, API conventions, CI/build documentation | Clean install/build; health endpoint; migrations apply to an empty DB; secrets absent from client bundle; SPA/API routes documented; keyboard and responsive smoke review |
| 2. Core meetings | Complete meeting lifecycle, device lobby, permissions, controls, SFU, chat/presence, host actions, reconnect, TURN | Two devices on separate networks join by link/code; two-way audio/video; mic/camera state sync; screen share start/stop; join/leave/reconnect and full-room states pass; SFU supports target capacity |
| 3. Virtual room | Layouts, background scenes, segmentation controls/fallback, dynamic seating | 2–6 participants render correct layouts; join/leave reflows; effect toggles and restores raw video; unsupported/model failure is surfaced without breaking call |
| 4. Data visualization | CSV/JSON then XLSX import, preview, chart builder, filters, export | Valid/invalid/oversized files handled; user can map fields, create/edit/delete at least common chart types, and export dashboard/data |
| 5. Collaboration | Meeting-linked dashboards, shared state, roles, reconnect resync | Two clients see versioned chart/filter changes within 500 ms on normal test network; unauthorized writes rejected; reconnect restores latest revision |
| 6. Advanced AI | Experimental face/eye landmarks and gaze alignment | Opt-in capability check; measured frame budget and quality criteria on supported devices; clear disable/fallback; no frame upload without explicit separate consent |
| 7. Hardening | Automated and manual functional, compatibility, load, privacy/security, accessibility, and operations checks | Core acceptance suite passes on target browsers; load/reconnect objectives documented; security findings triaged; runbook and demo scenarios published |

## Phase 1 execution against this repository

The basic application layout, Vite build configuration, room page, environment examples, health route, and basic development instructions already exist. Avoid replacing them wholesale. The highest-value remaining foundation work is: (1) document and validate all environment variables at startup, (2) choose and implement a real session strategy rather than relying on browser-stored identity hints, (3) add PostgreSQL schema/migrations only when durable account/history requirements are activated, and (4) define whether production deploys the API/realtime gateway on a long-lived host or on a platform that explicitly supports Socket.IO upgrades. The current in-memory room store is suitable for one process and a demo, not multi-instance production.

Do not add a database solely to claim Phase 1 completion: the existing PRD explicitly scopes the current MVP to no persisted user data. For the extended product prompt, introduce persistence as a deliberate next foundation milestone before account history, dashboards, or horizontally scaled rooms are implemented.
