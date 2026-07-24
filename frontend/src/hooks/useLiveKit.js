import { useEffect, useRef, useState } from "react";
import { Room, Track, ConnectionState } from "livekit-client";

/**
 * useLiveKit — connects to a LiveKit room and exposes participants with
 * their audio/video tracks plus mic/camera/screen-share controls.
 *
 * On connect, the local participant's camera and mic are published
 * automatically (if the corresponding permissions allow it), so the user
 * appears in the video grid immediately without having to click anything.
 */
export function useLiveKit(token, url, enabled, permissions) {
  const [participants, setParticipants] = useState([]);
  const [localParticipant, setLocalParticipant] = useState(null);
  const [isMicOn, setIsMicOn] = useState(false);
  const [isCamOn, setIsCamOn] = useState(false);
  const [isSharing, setIsSharing] = useState(false);
  const [connectionState, setConnectionState] = useState(ConnectionState.Disconnected);
  const [error, setError] = useState(null);
  // Non-fatal warning when the browser denies camera/mic permission. The
  // LiveKit connection itself is still live — the user can grant permission
  // and toggle the mic/camera buttons to retry.
  const [publishWarning, setPublishWarning] = useState(null);
  const roomRef = useRef(null);
  // Track whether we've already attempted the initial publish for this room.
  const publishedRef = useRef(false);

  useEffect(() => {
    if (!enabled || !token || !url) return;
    let cancelled = false;
    publishedRef.current = false;

    const room = new Room({ adaptiveStream: true, dynacast: true });
    roomRef.current = room;

    const update = () => {
      if (cancelled) return;
      const parts = Array.from(room.remoteParticipants.values()).map((p) => ({
        identity: p.identity,
        name: p.name || p.identity,
        audioTrack: p.getTrackPublication(Track.Source.Microphone)?.track,
        videoTrack: p.getTrackPublication(Track.Source.Camera)?.track,
        screenTrack: p.getTrackPublication(Track.Source.ScreenShare)?.track,
        isLocal: false,
      }));
      const local = room.localParticipant;
      setParticipants(parts);
      setLocalParticipant({
        identity: local.identity,
        name: local.name || local.identity,
        audioTrack: local.getTrackPublication(Track.Source.Microphone)?.track,
        videoTrack: local.getTrackPublication(Track.Source.Camera)?.track,
        screenTrack: local.getTrackPublication(Track.Source.ScreenShare)?.track,
        isLocal: true,
      });
    };

    room.on("participant-connected", update);
    room.on("participant-disconnected", update);
    room.on("track-subscribed", update);
    room.on("track-unsubscribed", update);
    room.on("track-muted", update);
    room.on("track-unmuted", update);
    room.on("local-track-published", update);
    room.on("local-track-unpublished", update);
    room.on("connectionStateChanged", (state) => setConnectionState(state));

    setConnectionState(ConnectionState.Connecting);
    setError(null);
    setPublishWarning(null);

    room
      .connect(url, token, { autoSubscribe: true })
      .then(async () => {
        if (cancelled) return;
        setConnectionState(ConnectionState.Connected);
        setPublishWarning(null);
        update();

        // Auto-publish camera + mic on connect (if permitted), so the user
        // appears in the grid immediately. Ask for browser permission here.
        if (!publishedRef.current) {
          publishedRef.current = true;
          const canVideo = permissions ? permissions.video : true;
          const canAudio = permissions ? permissions.audio : true;
          try {
            if (canVideo) {
              await room.localParticipant.setCameraEnabled(true);
              setIsCamOn(true);
            }
            if (canAudio) {
              await room.localParticipant.setMicrophoneEnabled(true);
              setIsMicOn(true);
            }
            update();
          } catch (e) {
            // Browser denied permission or no device — NOT fatal. The LiveKit
            // connection is still live; the user can grant permission and
            // click the mic/camera buttons to retry.
            console.warn("Auto-publish failed (permission denied?):", e.message);
            setPublishWarning(`Camera/mic permission needed: ${e.message}`);
          }
        }
      })
      .catch((err) => {
        if (cancelled) return;
        console.error("LiveKit connect failed:", err);
        setError(`Failed to connect to audio/video: ${err.message}`);
        setConnectionState(ConnectionState.Disconnected);
      });

    return () => {
      cancelled = true;
      room.disconnect(true).catch(() => {});
      roomRef.current = null;
      // NOTE: we intentionally do NOT reset connectionState here. In React
      // StrictMode (dev), the effect runs mount→cleanup→mount. If we reset
      // to Disconnected in the cleanup, it races with the second mount's
      // setConnectionState(Connecting) and can leave the badge stuck on
      // "off". The next mount will set the correct state. On a real unmount
      // (leaving the room), the component is destroyed so the state doesn't
      // matter.
    };
  }, [token, url, enabled]);

  // React to permission changes mid-call: if the admin revokes audio/video,
  // unpublish the corresponding local track so we stop sending media.
  useEffect(() => {
    const room = roomRef.current;
    if (!room || connectionState !== ConnectionState.Connected) return;
    if (!permissions) return;
    if (!permissions.audio && isMicOn) {
      room.localParticipant.setMicrophoneEnabled(false).then(() => setIsMicOn(false)).catch(() => {});
    }
    if (!permissions.video && isCamOn) {
      room.localParticipant.setCameraEnabled(false).then(() => setIsCamOn(false)).catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [permissions, connectionState]);

  const toggleMic = async () => {
    const room = roomRef.current;
    if (!room) return;
    try {
      const pub = await room.localParticipant.setMicrophoneEnabled(!isMicOn);
      setIsMicOn(!!pub);
      setPublishWarning(null); // permission granted — clear the warning
    } catch (err) {
      console.error("mic toggle failed", err);
      setPublishWarning(`Mic permission needed: ${err.message}`);
    }
  };

  const toggleCam = async () => {
    const room = roomRef.current;
    if (!room) return;
    try {
      const pub = await room.localParticipant.setCameraEnabled(!isCamOn);
      setIsCamOn(!!pub);
      setPublishWarning(null); // permission granted — clear the warning
    } catch (err) {
      console.error("cam toggle failed", err);
      setPublishWarning(`Camera permission needed: ${err.message}`);
    }
  };

  const toggleScreenShare = async () => {
    const room = roomRef.current;
    if (!room) return;
    try {
      const pub = await room.localParticipant.setScreenShareEnabled(!isSharing);
      setIsSharing(!!pub);
    } catch (err) {
      console.error("screen share toggle failed", err);
      setError(`Screen share error: ${err.message}`);
    }
  };

  return {
    participants,
    localParticipant,
    isMicOn,
    isCamOn,
    isSharing,
    connectionState,
    error,
    publishWarning,
    toggleMic,
    toggleCam,
    toggleScreenShare,
  };
}
