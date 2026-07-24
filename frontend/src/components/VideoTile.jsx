import React, { useEffect, useRef } from "react";

/**
 * VideoTile — attaches a LiveKit video track to a <video> element and an
 * audio track to an <audio> element (for remote participants). Local audio
 * is intentionally not attached to avoid hearing yourself.
 */
export default function VideoTile({ participant, label, pinned, onPin }) {
  const videoRef = useRef(null);
  const audioRef = useRef(null);

  // Attach/detach the video track.
  useEffect(() => {
    const el = videoRef.current;
    if (!el || !participant?.videoTrack) return;
    participant.videoTrack.attach(el);
    return () => {
      try {
        participant.videoTrack.detach(el);
      } catch {
        /* noop */
      }
    };
  }, [participant]);

  // Attach/detach the audio track for REMOTE participants only.
  // Local audio is muted via the muted attribute on the <video> and we
  // never attach the local mic track, so there's no echo.
  useEffect(() => {
    const el = audioRef.current;
    if (!el || !participant?.audioTrack || participant.isLocal) return;
    participant.audioTrack.attach(el);
    return () => {
      try {
        participant.audioTrack.detach(el);
      } catch {
        /* noop */
      }
    };
  }, [participant]);

  return (
    <div
      style={{
        position: "relative",
        background: "#0f172a",
        borderRadius: 10,
        overflow: "hidden",
        aspectRatio: "4 / 3",
        minHeight: 110,
        border: pinned ? "2px solid var(--accent)" : "1px solid var(--border)",
      }}
      onDoubleClick={onPin}
    >
      {/* Hidden audio element for remote participant's mic track */}
      {!participant?.isLocal && <audio ref={audioRef} autoPlay />}
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted={participant?.isLocal}
        style={{ width: "100%", height: "100%", objectFit: "cover", transform: "scaleX(-1)" }}
      />
      {!participant?.videoTrack && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: "#94a3b8",
            fontWeight: 600,
          }}
        >
          {label?.[0]?.toUpperCase() || "?"}
        </div>
      )}
      <div
        style={{
          position: "absolute",
          bottom: 4,
          left: 6,
          background: "rgba(0,0,0,0.6)",
          color: "#fff",
          fontSize: "0.72rem",
          padding: "0.1rem 0.4rem",
          borderRadius: 4,
        }}
      >
        {label}
      </div>
      {onPin && (
        <button
          onClick={onPin}
          title={pinned ? "Unpin" : "Pin to spotlight"}
          style={{
            position: "absolute",
            top: 4,
            right: 4,
            background: "rgba(0,0,0,0.6)",
            color: "#fff",
            border: "none",
            borderRadius: 6,
            padding: "0.15rem 0.4rem",
            fontSize: "0.8rem",
            cursor: "pointer",
          }}
        >
          {pinned ? "▾" : "▴"}
        </button>
      )}
    </div>
  );
}
