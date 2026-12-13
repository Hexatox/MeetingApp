import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { getIceServers, getSignalingBaseUrl } from '../lib/iceConfig';
import type {
  JoinAck,
  Participant,
  RemotePeerState,
  ScreenShareAck,
  ChatMessage,
} from '../types/meeting';

interface PeerRecord {
  pc: RTCPeerConnection;
  makingOffer: boolean;
  ignoreOffer: boolean;
  isSettingRemoteAnswerPending: boolean;
  iceQueue: RTCIceCandidateInit[];
  audioSender: RTCRtpSender | null;
  cameraSender: RTCRtpSender | null;
  screenSender: RTCRtpSender | null;
  cameraStream: MediaStream;
  incomingStreams: Map<string, MediaStream>;
  disconnectTimer: number | null;
}

interface UsePeersOptions {
  roomCode: string;
  userName: string;
  localStream: MediaStream | null;
  audioEnabled: boolean;
  videoEnabled: boolean;
  onRoomError: (error: string, code?: string) => void;
  onNotice: (message: string) => void;
  googleCredential?: string | null;
  userId?: string;
  onWaiting?: () => void;
  onAdmitted?: () => void;
}

export function usePeers({
  roomCode,
  userName,
  localStream,
  audioEnabled,
  videoEnabled,
  onRoomError,
  onNotice,
  googleCredential,
  userId,
  onWaiting,
  onAdmitted,
}: UsePeersOptions) {
  const [selfId, setSelfId] = useState<string | null>(null);
  const [peers, setPeers] = useState<RemotePeerState[]>([]);
  const [presenterId, setPresenterId] = useState<string | null>(null);
  const [presenterStreamId, setPresenterStreamId] = useState<string | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<'connecting' | 'connected' | 'reconnecting'>('connecting');
  const [isHost, setIsHost] = useState(false);
  const [admissionMode, setAdmissionModeState] = useState<'manual' | 'auto'>('auto');
  const [joinRequests, setJoinRequests] = useState<Participant[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);

  const socketRef = useRef<Socket | null>(null);
  const selfIdRef = useRef<string | null>(null);
  const peerRecordsRef = useRef<Map<string, PeerRecord>>(new Map());
  const participantsRef = useRef<Map<string, Participant>>(new Map());
  const localStreamRef = useRef<MediaStream | null>(localStream);
  const audioEnabledRef = useRef<boolean>(audioEnabled);
  const videoEnabledRef = useRef<boolean>(videoEnabled);
  const localScreenStreamRef = useRef<MediaStream | null>(null);
  const presenterIdRef = useRef<string | null>(null);
  const presenterStreamIdRef = useRef<string | null>(null);
  const onRoomErrorRef = useRef(onRoomError);
  const onNoticeRef = useRef(onNotice);
  const onWaitingRef = useRef(onWaiting);
  const onAdmittedRef = useRef(onAdmitted);

  localStreamRef.current = localStream;
  audioEnabledRef.current = audioEnabled;
  videoEnabledRef.current = videoEnabled;
  onRoomErrorRef.current = onRoomError;
  onNoticeRef.current = onNotice;
  onWaitingRef.current = onWaiting;
  onAdmittedRef.current = onAdmitted;

  const syncPeersState = useCallback(() => {
    const list: RemotePeerState[] = [];
    for (const [peerId, participant] of participantsRef.current.entries()) {
      const record = peerRecordsRef.current.get(peerId);
      let cameraStream: MediaStream | null = null;
      let screenStream: MediaStream | null = null;

      if (record) {
        const activePresenter = presenterIdRef.current === peerId;
        const expectedScreenId = presenterStreamIdRef.current;
        const desiredCameraTracks = new Map<string, MediaStreamTrack>();

        for (const [streamId, stream] of record.incomingStreams.entries()) {
          const liveTracks = stream.getTracks().filter((t) => t.readyState === 'live');
          if (liveTracks.length === 0) continue;

          const isDesignatedScreen =
            activePresenter && expectedScreenId && streamId === expectedScreenId;
          const isFallbackScreen =
            activePresenter &&
            !expectedScreenId &&
            !screenStream &&
            stream.getVideoTracks().length > 0 &&
            stream.getAudioTracks().length === 0;

          if (isDesignatedScreen || isFallbackScreen) {
            screenStream = stream;
          } else {
            for (const track of liveTracks) {
              desiredCameraTracks.set(track.id, track);
            }
          }
        }

        // Mutate the persistent MediaStream in place so <video srcObject> stays stable
        for (const existing of record.cameraStream.getTracks()) {
          if (!desiredCameraTracks.has(existing.id)) {
            record.cameraStream.removeTrack(existing);
          }
        }
        for (const track of desiredCameraTracks.values()) {
          if (!record.cameraStream.getTracks().some((t) => t.id === track.id)) {
            record.cameraStream.addTrack(track);
          }
        }

        if (record.cameraStream.getTracks().length > 0) {
          cameraStream = record.cameraStream;
        }
      }

      list.push({
        ...participant,
        stream: cameraStream,
        screenStream,
        connectionState: record?.pc.connectionState ?? 'new',
      });
    }
    setPeers(list);
  }, []);

  const closePeerRecord = useCallback((peerId: string) => {
    const record = peerRecordsRef.current.get(peerId);
    if (!record) return;
    if (record.disconnectTimer !== null) {
      window.clearTimeout(record.disconnectTimer);
    }
    record.pc.onicecandidate = null;
    record.pc.ontrack = null;
    record.pc.onnegotiationneeded = null;
    record.pc.onconnectionstatechange = null;
    record.pc.oniceconnectionstatechange = null;
    record.pc.close();
    peerRecordsRef.current.delete(peerId);
  }, []);

  const isPoliteWith = useCallback((peerId: string): boolean => {
    const mine = selfIdRef.current ?? '';
    return mine < peerId;
  }, []);

  const getOrCreatePeer = useCallback(
    (peerId: string): PeerRecord => {
      const existing = peerRecordsRef.current.get(peerId);
      if (existing) return existing;

      const pc = new RTCPeerConnection({ iceServers: getIceServers() });
      const record: PeerRecord = {
        pc,
        makingOffer: false,
        ignoreOffer: false,
        isSettingRemoteAnswerPending: false,
        iceQueue: [],
        audioSender: null,
        cameraSender: null,
        screenSender: null,
        cameraStream: new MediaStream(),
        incomingStreams: new Map(),
        disconnectTimer: null,
      };

      const stream = localStreamRef.current;
      const audioTrack = stream?.getAudioTracks().find((t) => t.readyState === 'live') ?? null;
      const videoTrack = stream?.getVideoTracks().find((t) => t.readyState === 'live') ?? null;

      if (audioTrack && stream) {
        record.audioSender = pc.addTrack(audioTrack, stream);
      } else {
        const audioTransceiver = pc.addTransceiver('audio', { direction: 'sendrecv' });
        record.audioSender = audioTransceiver.sender;
      }

      if (videoTrack && stream) {
        record.cameraSender = pc.addTrack(videoTrack, stream);
      } else {
        const videoTransceiver = pc.addTransceiver('video', { direction: 'sendrecv' });
        record.cameraSender = videoTransceiver.sender;
      }

      const activeScreen = localScreenStreamRef.current;
      const screenTrack = activeScreen?.getVideoTracks().find((t) => t.readyState === 'live') ?? null;
      if (screenTrack && activeScreen) {
        record.screenSender = pc.addTrack(screenTrack, activeScreen);
      }

      pc.onnegotiationneeded = async () => {
        const socket = socketRef.current;
        if (!socket || !socket.connected) return;
        try {
          record.makingOffer = true;
          await pc.setLocalDescription();
          if (pc.localDescription) {
            socket.emit('offer', {
              to: peerId,
              sdp: pc.localDescription,
            });
          }
        } catch (err) {
          console.error('onnegotiationneeded failed:', err);
        } finally {
          record.makingOffer = false;
        }
      };

      pc.onicecandidate = (event) => {
        if (!event.candidate) return;
        socketRef.current?.emit('ice-candidate', {
          to: peerId,
          candidate: event.candidate.toJSON(),
        });
      };

      pc.ontrack = (event) => {
        const remoteStream = event.streams[0] ?? new MediaStream([event.track]);
        record.incomingStreams.set(remoteStream.id, remoteStream);

        const handleTrackGone = () => {
          const stillHasLive = remoteStream.getTracks().some((t) => t.readyState === 'live');
          if (!stillHasLive) {
            record.incomingStreams.delete(remoteStream.id);
          }
          syncPeersState();
        };

        event.track.onended = handleTrackGone;
        remoteStream.onremovetrack = handleTrackGone;
        syncPeersState();
      };

      const maybeRestartIce = () => {
        if (pc.signalingState === 'closed') return;
        if (!isPoliteWith(peerId) && typeof pc.restartIce === 'function') {
          pc.restartIce();
        }
      };

      pc.oniceconnectionstatechange = () => {
        if (record.disconnectTimer !== null) {
          window.clearTimeout(record.disconnectTimer);
          record.disconnectTimer = null;
        }
        if (pc.iceConnectionState === 'failed') {
          maybeRestartIce();
        } else if (pc.iceConnectionState === 'disconnected') {
          record.disconnectTimer = window.setTimeout(() => {
            if (pc.iceConnectionState === 'disconnected' || pc.iceConnectionState === 'failed') {
              maybeRestartIce();
            }
          }, 4000);
        }
        syncPeersState();
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed') {
          maybeRestartIce();
        }
        syncPeersState();
      };

      peerRecordsRef.current.set(peerId, record);
      return record;
    },
    [isPoliteWith, syncPeersState]
  );

  useEffect(() => {
    let disposed = false;
    const baseUrl = getSignalingBaseUrl();
    const socket = io(baseUrl || undefined, {
      transports: ['websocket', 'polling'],
      reconnectionAttempts: 10,
    });
    socketRef.current = socket;

    const joinCurrentRoom = () => {
      socket.emit(
        'join-room',
        {
          code: roomCode,
          name: userName,
          audioEnabled: audioEnabledRef.current,
          videoEnabled: videoEnabledRef.current,
          googleCredential,
          userId,
        },
        (ack: JoinAck) => {
          if (disposed) return;
          if (!ack?.ok) {
            onRoomErrorRef.current(
              ack?.error || 'Unable to join the meeting.',
              ack?.code
            );
            return;
          }
          if (ack.waiting) { onWaitingRef.current?.(); return; }
          setIsHost(Boolean(ack.isHost));
          setAdmissionModeState(ack.admissionMode ?? 'auto');
          setConnectionStatus('connected');
          selfIdRef.current = ack.selfId ?? socket.id ?? null;
          setSelfId(selfIdRef.current);

          presenterIdRef.current = ack.presenterId ?? null;
          presenterStreamIdRef.current = ack.presenterStreamId ?? null;
          setPresenterId(presenterIdRef.current);
          setPresenterStreamId(presenterStreamIdRef.current);
        }
      );
    };

    socket.on('connect', () => {
      if (disposed) return;
      joinCurrentRoom();
    });

    socket.on('waiting-room', () => onWaitingRef.current?.());
    socket.on('join-request', ({ user }: { user: Participant }) => setJoinRequests((current) => [...current.filter((item) => item.id !== user.id), user]));
    socket.on('admitted', () => { onAdmittedRef.current?.(); setConnectionStatus('connected'); });
    socket.on('admission-mode-changed', ({ mode }: { mode: 'manual' | 'auto' }) => setAdmissionModeState(mode));
    socket.on('admission-denied', () => onRoomErrorRef.current('The host did not admit you to this meeting.', 'ADMISSION_DENIED'));
    socket.on('chat-message', (message: ChatMessage) => setChatMessages((current) => [...current.slice(-199), message]));

    socket.io.on('reconnect_attempt', () => {
      if (!disposed) setConnectionStatus('reconnecting');
    });

    socket.on('disconnect', () => {
      if (!disposed) setConnectionStatus('reconnecting');
    });

    socket.on(
      'room-users',
      ({
        users,
        presenterId: activePresenterId,
        presenterStreamId: activePresenterStreamId,
      }: {
        users: Participant[];
        presenterId: string | null;
        presenterStreamId: string | null;
      }) => {
        if (disposed) return;
        presenterIdRef.current = activePresenterId ?? null;
        presenterStreamIdRef.current = activePresenterStreamId ?? null;
        setPresenterId(presenterIdRef.current);
        setPresenterStreamId(presenterStreamIdRef.current);

        // Clean up any stale peer connections (e.g. after socket reconnect)
        const nextIds = new Set(users.map((u) => u.id));
        for (const existingId of Array.from(peerRecordsRef.current.keys())) {
          if (!nextIds.has(existingId)) {
            closePeerRecord(existingId);
          }
        }

        participantsRef.current.clear();
        for (const user of users) {
          participantsRef.current.set(user.id, user);
          getOrCreatePeer(user.id);
        }
        syncPeersState();
      }
    );

    socket.on('user-joined', ({ user }: { user: Participant }) => {
      if (disposed) return;
      participantsRef.current.set(user.id, user);
      getOrCreatePeer(user.id);
      syncPeersState();
    });

    socket.on('user-left', ({ userId }: { userId: string }) => {
      if (disposed) return;
      participantsRef.current.delete(userId);
      closePeerRecord(userId);
      if (presenterIdRef.current === userId) {
        presenterIdRef.current = null;
        presenterStreamIdRef.current = null;
        setPresenterId(null);
        setPresenterStreamId(null);
      }
      syncPeersState();
    });

    socket.on(
      'offer',
      async ({ from, sdp }: { from: string; sdp: RTCSessionDescriptionInit }) => {
        if (disposed) return;
        const record = getOrCreatePeer(from);
        const { pc } = record;
        const polite = isPoliteWith(from);

        try {
          const readyForOffer =
            !record.makingOffer &&
            (pc.signalingState === 'stable' || record.isSettingRemoteAnswerPending);
          const offerCollision = !readyForOffer;
          record.ignoreOffer = !polite && offerCollision;
          if (record.ignoreOffer) {
            return;
          }

          await pc.setRemoteDescription(sdp);
          while (record.iceQueue.length > 0) {
            const candidate = record.iceQueue.shift();
            if (candidate) {
              await pc.addIceCandidate(candidate).catch(() => {});
            }
          }

          await pc.setLocalDescription();
          if (pc.localDescription) {
            socket.emit('answer', {
              to: from,
              sdp: pc.localDescription,
            });
          }
        } catch (err) {
          console.error('Error handling offer from', from, err);
        }
      }
    );

    socket.on(
      'answer',
      async ({ from, sdp }: { from: string; sdp: RTCSessionDescriptionInit }) => {
        if (disposed) return;
        const record = peerRecordsRef.current.get(from);
        if (!record) return;
        const { pc } = record;
        if (pc.signalingState === 'closed') return;

        try {
          record.isSettingRemoteAnswerPending = true;
          await pc.setRemoteDescription(sdp);
          while (record.iceQueue.length > 0) {
            const candidate = record.iceQueue.shift();
            if (candidate) {
              await pc.addIceCandidate(candidate).catch(() => {});
            }
          }
        } catch (err) {
          console.error('Error handling answer from', from, err);
        } finally {
          record.isSettingRemoteAnswerPending = false;
        }
      }
    );

    socket.on(
      'ice-candidate',
      async ({ from, candidate }: { from: string; candidate: RTCIceCandidateInit }) => {
        if (disposed || !candidate) return;
        const record = getOrCreatePeer(from);
        const { pc } = record;

        try {
          if (pc.remoteDescription) {
            await pc.addIceCandidate(candidate);
          } else {
            record.iceQueue.push(candidate);
          }
        } catch (err) {
          if (!record.ignoreOffer) {
            console.error('Error adding ICE candidate from', from, err);
          }
        }
      }
    );

    socket.on(
      'media-state',
      ({
        userId,
        audioEnabled: remoteAudio,
        videoEnabled: remoteVideo,
      }: {
        userId: string;
        audioEnabled: boolean;
        videoEnabled: boolean;
      }) => {
        if (disposed) return;
        const existing = participantsRef.current.get(userId);
        if (!existing) return;
        participantsRef.current.set(userId, {
          ...existing,
          audioEnabled: remoteAudio,
          videoEnabled: remoteVideo,
        });
        syncPeersState();
      }
    );

    socket.on(
      'screen-share-start',
      ({ userId, streamId }: { userId: string; streamId: string | null }) => {
        if (disposed) return;
        presenterIdRef.current = userId;
        presenterStreamIdRef.current = streamId;
        setPresenterId(userId);
        setPresenterStreamId(streamId);
        syncPeersState();
      }
    );

    socket.on('screen-share-stop', ({ userId }: { userId: string }) => {
      if (disposed) return;
      if (presenterIdRef.current === userId) {
        presenterIdRef.current = null;
        presenterStreamIdRef.current = null;
        setPresenterId(null);
        setPresenterStreamId(null);
      }
      const record = peerRecordsRef.current.get(userId);
      if (record) {
        // Remove any stream that belonged to screen share
        for (const [id, stream] of record.incomingStreams.entries()) {
          if (stream.getAudioTracks().length === 0 && stream.getTracks().every((t) => t.readyState !== 'live')) {
            record.incomingStreams.delete(id);
          }
        }
      }
      syncPeersState();
    });

    const handleBeforeUnload = () => {
      socket.emit('leave-room');
    };
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      disposed = true;
      window.removeEventListener('beforeunload', handleBeforeUnload);
      socket.emit('leave-room');
      socket.disconnect();
      socketRef.current = null;
      for (const peerId of Array.from(peerRecordsRef.current.keys())) {
        closePeerRecord(peerId);
      }
      participantsRef.current.clear();
    };
  }, [closePeerRecord, getOrCreatePeer, googleCredential, isPoliteWith, roomCode, syncPeersState, userId, userName]);

  const emitMediaState = useCallback((nextAudio: boolean, nextVideo: boolean) => {
    socketRef.current?.emit('media-state', {
      audioEnabled: nextAudio,
      videoEnabled: nextVideo,
    });
  }, []);

  const setAdmissionMode = useCallback((mode: 'manual' | 'auto') => {
    socketRef.current?.emit('set-admission-mode', { mode }, (ack: { ok: boolean; error?: string }) => { if (!ack?.ok) onNoticeRef.current(ack?.error ?? 'Could not update admission mode.'); });
  }, []);
  const admitParticipant = useCallback((id: string, admit: boolean) => {
    socketRef.current?.emit('admit-participant', { userId: id, admit }, (ack: { ok: boolean; error?: string }) => { if (ack?.ok) setJoinRequests((current) => current.filter((item) => item.id !== id)); else onNoticeRef.current(ack?.error ?? 'Could not update waiting room.'); });
  }, []);

  const syncAudioTrack = useCallback(async (track: MediaStreamTrack | null, enabled: boolean) => {
    for (const record of peerRecordsRef.current.values()) {
      if (track && record.audioSender) {
        if (record.audioSender.track !== track) {
          await record.audioSender.replaceTrack(track).catch(() => {});
        }
      } else if (track && localStreamRef.current) {
        record.audioSender = record.pc.addTrack(track, localStreamRef.current);
      }
    }
    emitMediaState(enabled, videoEnabledRef.current);
  }, [emitMediaState]);

  const syncVideoTrack = useCallback(async (track: MediaStreamTrack | null, enabled: boolean) => {
    for (const record of peerRecordsRef.current.values()) {
      if (record.cameraSender) {
        await record.cameraSender.replaceTrack(track).catch(() => {});
      } else if (track && localStreamRef.current) {
        record.cameraSender = record.pc.addTrack(track, localStreamRef.current);
      }
    }
    emitMediaState(audioEnabledRef.current, enabled);
  }, [emitMediaState]);

  const startShareSignal = useCallback(
    (screenStream: MediaStream): Promise<ScreenShareAck> => {
      return new Promise((resolve) => {
        const socket = socketRef.current;
        if (!socket || !socket.connected) {
          resolve({ ok: false, error: 'Not connected to the meeting server.' });
          return;
        }
        socket.emit(
          'screen-share-start',
          { streamId: screenStream.id },
          (ack: ScreenShareAck) => {
            if (!ack?.ok) {
              resolve({ ok: false, error: ack?.error || 'Screen share blocked.' });
              return;
            }

            localScreenStreamRef.current = screenStream;
            presenterIdRef.current = selfIdRef.current;
            presenterStreamIdRef.current = screenStream.id;
            setPresenterId(selfIdRef.current);
            setPresenterStreamId(screenStream.id);

            const screenTrack = screenStream.getVideoTracks()[0];
            if (screenTrack) {
              for (const record of peerRecordsRef.current.values()) {
                if (record.screenSender) {
                  void record.screenSender.replaceTrack(screenTrack);
                } else {
                  record.screenSender = record.pc.addTrack(screenTrack, screenStream);
                }
              }
            }
            resolve({ ok: true });
          }
        );
      });
    },
    []
  );

  const stopShareSignal = useCallback(async () => {
    localScreenStreamRef.current = null;
    for (const record of peerRecordsRef.current.values()) {
      if (record.screenSender) {
        try {
          record.pc.removeTrack(record.screenSender);
        } catch {
          // Ignore if already removed
        }
        record.screenSender = null;
      }
    }

    if (presenterIdRef.current === selfIdRef.current) {
      presenterIdRef.current = null;
      presenterStreamIdRef.current = null;
      setPresenterId(null);
      setPresenterStreamId(null);
    }

    socketRef.current?.emit('screen-share-stop');
  }, []);

  const leaveRoom = useCallback(() => {
    socketRef.current?.emit('leave-room');
    socketRef.current?.disconnect();
    for (const peerId of Array.from(peerRecordsRef.current.keys())) {
      closePeerRecord(peerId);
    }
    participantsRef.current.clear();
      setChatMessages([]);
    setPeers([]);
  }, [closePeerRecord]);

  const sendChatMessage = useCallback((text: string) => {
    const trimmed = text.trim();
    if (!trimmed || trimmed.length > 500) return;
    socketRef.current?.emit('chat-message', { text: trimmed });
  }, []);

  return {
    selfId,
    peers,
    presenterId,
    presenterStreamId,
    connectionStatus,
    syncAudioTrack,
    syncVideoTrack,
    startShareSignal,
    stopShareSignal,
    leaveRoom,
    notify: onNoticeRef.current,
    isHost,
    admissionMode,
    joinRequests,
    setAdmissionMode,
    admitParticipant,
    chatMessages,
    sendChatMessage,
  };
}
