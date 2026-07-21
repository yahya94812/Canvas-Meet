import { useState } from "react";
import {
  LiveKitRoom,
  GridLayout,
  ParticipantTile,
  useTracks,
  RoomAudioRenderer,
  ControlBar,
} from "@livekit/components-react";
import "@livekit/components-styles";
import { Track } from "livekit-client";
import { generateToken } from "./generateToken";

const LIVEKIT_URL = "wss://tmp-0z1dsn5y.livekit.cloud";

function VideoGrid() {
  const tracks = useTracks(
    [Track.Source.Camera, Track.Source.ScreenShare],
    { onlySubscribed: false }
  );
  return (
    <GridLayout tracks={tracks} style={{ height: "80vh" }}>
      <ParticipantTile />
    </GridLayout>
  );
}

export default function LiveKitComponent() {
  const [joined, setJoined] = useState(false);
  const [room, setRoom] = useState("test-room");
  const [name, setName] = useState("");
  const [token, setToken] = useState("");

  const handleJoin = async () => {
    const t = await generateToken(room, name || `user-${Date.now()}`);
    setToken(t);
    setJoined(true);
  };

  if (!joined) {
    return (
      <div style={{ padding: 40 }}>
        <input placeholder="Room name" value={room} onChange={(e) => setRoom(e.target.value)} />
        <input placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} />
        <button onClick={handleJoin}>Join</button>
      </div>
    );
  }

  return (
    <LiveKitRoom
      video
      audio
      token={token}
      serverUrl={LIVEKIT_URL}
      data-lk-theme="default"
      onDisconnected={() => setJoined(false)}
    >
      <VideoGrid />
      <RoomAudioRenderer />
      <ControlBar />
    </LiveKitRoom>
  );
}