// generateToken.ts
import { SignJWT } from "jose";

const API_KEY = "APIJ4o6eQrRT2BV";
const API_SECRET = "4hqttmyjMfrTqdLGRRe3S6kY7ALCr3IatEmepLIbuvqB";

export async function generateToken(room: string, identity: string) {
  const secret = new TextEncoder().encode(API_SECRET);

  return await new SignJWT({
    video: {
      room,
      roomJoin: true,
      canPublish: true,
      canSubscribe: true,
    },
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer(API_KEY)
    .setSubject(identity)
    .setJti(crypto.randomUUID())
    .setIssuedAt()
    .setExpirationTime("10h")
    .sign(secret);
}