// @ts-types="npm:@types/libsodium-wrappers@0.8.2"
import sodium from "npm:libsodium-wrappers@0.8.4";

export enum Kind {
  SOS = 0,
  UPDATE = 1,
  ACK = 2,
  RECEIPT = 3,
}

export enum Priority {
  CRITICAL = 0,
  URGENT = 1,
  INFO = 2,
}

export enum AckStatus {
  ACKNOWLEDGED = 0,
  RESOLVED = 1,
  FALSE = 2,
}

export const TTL_SECONDS: Record<Priority, number> = {
  [Priority.CRITICAL]: 72 * 3600,
  [Priority.URGENT]: 48 * 3600,
  [Priority.INFO]: 24 * 3600,
};

export const VERSION = 1;
export const HEADER_SIZE = 61;
export const SIG_SIZE = 64;
export const OVERHEAD = HEADER_SIZE + SIG_SIZE;
export const MAX_SIZE = 300;
export const HOPS_OFFSET = 27;
export const MSG_ID_SIZE = 16;
export const KEY_SIZE = 32;
export const SEAL_OVERHEAD = 48;
export const SOS_FIXED = 16;
export const MAX_PAYLOAD = 96;
export const LOCATION_SIZE = 12;
export const UPDATE_BODY_SIZE = MSG_ID_SIZE + SEAL_OVERHEAD + LOCATION_SIZE;
export const SERVER_BODY_SIZE = MSG_ID_SIZE + 1 + 4;
const NO_FIX = -0x80000000;

export interface DecodedEnvelope {
  version: number;
  kind: Kind;
  msgId: Uint8Array;
  msgIdUuid: string;
  prefixHex: string;
  prefixBigInt: bigint;
  priority: Priority;
  createdAt: number;
  expiresAt: number;
  hops: number;
  senderKey: Uint8Array;
  keyId: number;
  body: Uint8Array;
  sig: Uint8Array;
  bytes: Uint8Array;
}

export interface SosPayload {
  latE7: number | null;
  lonE7: number | null;
  accuracyM: number;
  fixAgeS: number;
  people: number;
  injured: number;
  flags: number;
  isTest: boolean;
  note: string;
}

export interface LocationFix {
  latE7: number | null;
  lonE7: number | null;
  accuracyM: number;
  fixAgeS: number;
}

export interface ServerKeySecret {
  keyId: number;
  signPub: Uint8Array;
  signSecret: Uint8Array;
  boxPub: Uint8Array;
  boxSecret: Uint8Array;
}

let sodiumReadyPromise: Promise<typeof sodium> | null = null;

export async function getSodium(): Promise<typeof sodium> {
  if (!sodiumReadyPromise) {
    sodiumReadyPromise = sodium.ready.then(() => sodium);
  }
  return await sodiumReadyPromise;
}

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim().toLowerCase();
  if (clean.length % 2 !== 0 || !/^[0-9a-f]*$/.test(clean)) {
    throw new Error("Invalid hex string");
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function bytesToHex(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += b.toString(16).padStart(2, "0");
  return s;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function msgIdToUuid(msgId: Uint8Array): string {
  if (msgId.length !== MSG_ID_SIZE) throw new Error("msgId must be 16 bytes");
  const h = bytesToHex(msgId);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

export function uuidToMsgId(uuid: string): Uint8Array {
  return hexToBytes(uuid.replaceAll("-", ""));
}

export function prefixHex(msgId: Uint8Array): string {
  return bytesToHex(msgId.subarray(0, 8));
}

/** Interprets the 8-byte prefix in little-endian signed 64-bit form matching Kotlin `IdPrefix.value`. */
export function prefixHexToBigInt(hex16: string): bigint {
  const bytes = hexToBytes(hex16);
  if (bytes.length !== 8) throw new Error("prefix must be 8 bytes");
  const view = new DataView(bytes.buffer, bytes.byteOffset, 8);
  return view.getBigInt64(0, true);
}

export function bigIntToPrefixHex(val: bigint): string {
  const buf = new Uint8Array(8);
  new DataView(buf.buffer).setBigInt64(0, val, true);
  return bytesToHex(buf);
}

export function decodeEnvelope(bytes: Uint8Array): DecodedEnvelope | null {
  if (bytes.length < OVERHEAD || bytes.length >= MAX_SIZE) return null;
  const version = bytes[0];
  const kind = bytes[1];
  const priority = bytes[18];
  if (version !== VERSION || kind > Kind.RECEIPT || priority > Priority.INFO) {
    return null;
  }

  const bodyLen = bytes.length - OVERHEAD;
  if (kind === Kind.SOS) {
    if (bodyLen < SEAL_OVERHEAD + SOS_FIXED || bodyLen > SEAL_OVERHEAD + MAX_PAYLOAD) return null;
  } else if (kind === Kind.UPDATE) {
    if (bodyLen !== UPDATE_BODY_SIZE) return null;
  } else if (kind === Kind.RECEIPT) {
    if (bodyLen !== SERVER_BODY_SIZE || bytes[HEADER_SIZE + MSG_ID_SIZE] !== 0) return null;
  } else if (kind === Kind.ACK) {
    if (bodyLen !== SERVER_BODY_SIZE || bytes[HEADER_SIZE + MSG_ID_SIZE] > AckStatus.FALSE) return null;
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const msgId = bytes.slice(2, 18);
  const createdAt = view.getUint32(19, true);
  const expiresAt = view.getUint32(23, true);
  const hops = bytes[HOPS_OFFSET];
  const senderKey = bytes.slice(28, 60);
  const keyId = bytes[60];
  const body = bytes.slice(HEADER_SIZE, bytes.length - SIG_SIZE);
  const sig = bytes.slice(bytes.length - SIG_SIZE);
  const pHex = prefixHex(msgId);

  return {
    version,
    kind,
    msgId,
    msgIdUuid: msgIdToUuid(msgId),
    prefixHex: pHex,
    prefixBigInt: prefixHexToBigInt(pHex),
    priority,
    createdAt,
    expiresAt,
    hops,
    senderKey,
    keyId,
    body,
    sig,
    bytes: bytes.slice(),
  };
}

export function signedPart(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(bytes.length - 1 - SIG_SIZE);
  out.set(bytes.subarray(0, HOPS_OFFSET), 0);
  out.set(bytes.subarray(HOPS_OFFSET + 1, bytes.length - SIG_SIZE), HOPS_OFFSET);
  return out;
}

export async function verifyEnvelopeSignature(env: DecodedEnvelope): Promise<boolean> {
  const s = await getSodium();
  try {
    return s.crypto_sign_verify_detached(env.sig, signedPart(env.bytes), env.senderKey);
  } catch {
    return false;
  }
}

export function decodeSosPayload(plain: Uint8Array): SosPayload | null {
  if (plain.length < SOS_FIXED || plain.length > MAX_PAYLOAD) return null;
  const view = new DataView(plain.buffer, plain.byteOffset, plain.byteLength);
  const rawLat = view.getInt32(0, true);
  const rawLon = view.getInt32(4, true);
  const latE7 = rawLat === NO_FIX ? null : rawLat;
  const lonE7 = rawLon === NO_FIX ? null : rawLon;
  if ((latE7 === null) !== (lonE7 === null)) return null;
  if (latE7 !== null && (latE7 < -900_000_000 || latE7 > 900_000_000)) return null;
  if (lonE7 !== null && (lonE7 < -1_800_000_000 || lonE7 > 1_800_000_000)) return null;

  const accuracyM = view.getUint16(8, true);
  const fixAgeS = view.getUint16(10, true);
  const people = plain[12];
  const injured = plain[13];
  if (people < 1 || people > 255 || injured > people) return null;

  const flags = view.getUint16(14, true);
  const note = new TextDecoder().decode(plain.subarray(SOS_FIXED));
  return {
    latE7,
    lonE7,
    accuracyM,
    fixAgeS,
    people,
    injured,
    flags,
    isTest: (flags & (1 << 15)) !== 0,
    note,
  };
}

export function decodeLocationPayload(plain: Uint8Array): LocationFix | null {
  if (plain.length !== LOCATION_SIZE) return null;
  const view = new DataView(plain.buffer, plain.byteOffset, plain.byteLength);
  const rawLat = view.getInt32(0, true);
  const rawLon = view.getInt32(4, true);
  const latE7 = rawLat === NO_FIX ? null : rawLat;
  const lonE7 = rawLon === NO_FIX ? null : rawLon;
  if ((latE7 === null) !== (lonE7 === null)) return null;
  if (latE7 !== null && (latE7 < -900_000_000 || latE7 > 900_000_000)) return null;
  if (lonE7 !== null && (lonE7 < -1_800_000_000 || lonE7 > 1_800_000_000)) return null;
  return {
    latE7,
    lonE7,
    accuracyM: view.getUint16(8, true),
    fixAgeS: view.getUint16(10, true),
  };
}

export async function openSosBody(
  env: DecodedEnvelope,
  secrets: Map<number, ServerKeySecret>,
): Promise<SosPayload | null> {
  if (env.kind !== Kind.SOS) return null;
  const keys = secrets.get(env.keyId);
  if (!keys) return null;
  const s = await getSodium();
  try {
    const plain = s.crypto_box_seal_open(env.body, keys.boxPub, keys.boxSecret);
    return decodeSosPayload(plain);
  } catch {
    return null;
  }
}

export async function openUpdateBody(
  env: DecodedEnvelope,
  secrets: Map<number, ServerKeySecret>,
): Promise<{ refMsgId: Uint8Array; refMsgIdUuid: string; location: LocationFix } | null> {
  if (env.kind !== Kind.UPDATE) return null;
  const keys = secrets.get(env.keyId);
  if (!keys) return null;
  const refMsgId = env.body.subarray(0, MSG_ID_SIZE);
  const sealed = env.body.subarray(MSG_ID_SIZE);
  const s = await getSodium();
  try {
    const plain = s.crypto_box_seal_open(sealed, keys.boxPub, keys.boxSecret);
    const location = decodeLocationPayload(plain);
    if (!location) return null;
    return {
      refMsgId: refMsgId.slice(),
      refMsgIdUuid: msgIdToUuid(refMsgId),
      location,
    };
  } catch {
    return null;
  }
}

export async function buildServerReply(
  kind: Kind.RECEIPT | Kind.ACK,
  refMsgId: Uint8Array,
  priority: Priority,
  expiresAt: number,
  status: number,
  at: number,
  secret: ServerKeySecret,
  msgId?: Uint8Array,
): Promise<Uint8Array> {
  const s = await getSodium();
  const replyId = msgId ?? s.randombytes_buf(MSG_ID_SIZE);
  if (replyId.length !== MSG_ID_SIZE || refMsgId.length !== MSG_ID_SIZE) {
    throw new Error("msgId must be 16 bytes");
  }
  const bytes = new Uint8Array(OVERHEAD + SERVER_BODY_SIZE);
  const view = new DataView(bytes.buffer);

  bytes[0] = VERSION;
  bytes[1] = kind;
  bytes.set(replyId, 2);
  bytes[18] = priority;
  view.setUint32(19, at >>> 0, true);
  view.setUint32(23, expiresAt >>> 0, true);
  bytes[HOPS_OFFSET] = 0;
  bytes.set(secret.signPub, 28);
  bytes[60] = secret.keyId & 0xff;

  bytes.set(refMsgId, HEADER_SIZE);
  bytes[HEADER_SIZE + MSG_ID_SIZE] = status & 0xff;
  view.setUint32(HEADER_SIZE + MSG_ID_SIZE + 1, at >>> 0, true);

  const sig = s.crypto_sign_detached(signedPart(bytes), secret.signSecret);
  bytes.set(sig, bytes.length - SIG_SIZE);
  return bytes;
}
