export interface Participant {
  id: string;
  name: string;
  audioEnabled: boolean;
  videoEnabled: boolean;
  userId?: string;
  isHost?: boolean;
}

export interface RemotePeerState extends Participant {
  stream: MediaStream | null;
  screenStream: MediaStream | null;
  connectionState: RTCPeerConnectionState | 'new';
}

export interface RoomSummary {
  code: string;
  count: number;
  maxParticipants: number;
  isFull: boolean;
}

export interface JoinAck {
  ok: boolean;
  selfId?: string;
  users?: Participant[];
  presenterId?: string | null;
  presenterStreamId?: string | null;
  maxParticipants?: number;
  waiting?: boolean;
  isHost?: boolean;
  admissionMode?: 'manual' | 'auto';
  code?: 'INVALID_NAME' | 'ROOM_NOT_FOUND' | 'ROOM_FULL' | 'AUTH_REQUIRED';
  error?: string;
}

export interface PreJoinState {
  name: string;
  audioEnabled: boolean;
  videoEnabled: boolean;
}

export interface ScreenShareAck {
  ok: boolean;
  error?: string;
}

export interface ChatMessage {
  id: string;
  userId: string;
  name: string;
  text: string;
  sentAt: number;
}
