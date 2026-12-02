/**
 * Canonical XRPL Payment serialization (binary format) and signing hashes.
 *
 * Fields are emitted in canonical (type, field) order. Signing preimage is
 * `0x53545800 ‖ fields`; the signed blob is `0x54584E00 ‖ fields ‖ TxnSignature`.
 * Sources: https://xrpl.org/serialization.html
 */
import { sha512 } from '@noble/hashes/sha2';
import { bytesToHex } from '@noble/hashes/utils';
import { decodeXrpAddress } from './address.js';

const SIGNING_PREFIX = Uint8Array.of(0x53, 0x54, 0x58, 0x00); // STX\0
const TRANSACTION_PREFIX = Uint8Array.of(0x54, 0x58, 0x4e, 0x00); // TXN\0

export interface PaymentFields {
  account: string;
  destination: string;
  amountDrops: bigint;
  feeDrops: bigint;
  sequence: number;
  lastLedgerSequence: number;
  destinationTag?: number | undefined;
  /** 33-byte compressed secp256k1 public key. */
  signingPublicKey: Uint8Array;
}

function u16be(value: number): Uint8Array {
  return Uint8Array.of((value >> 8) & 0xff, value & 0xff);
}

function u32be(value: number): Uint8Array {
  if (!Number.isInteger(value) || value < 0 || value > 0xffff_ffff) {
    throw new Error('INVALID_UINT32');
  }
  return Uint8Array.of(
    (value >>> 24) & 0xff,
    (value >>> 16) & 0xff,
    (value >>> 8) & 0xff,
    value & 0xff,
  );
}

function u64be(value: bigint): Uint8Array {
  if (value < 0n || value >= 1n << 62n) throw new Error('INVALID_XRP_AMOUNT');
  const out = new Uint8Array(8);
  new DataView(out.buffer).setBigUint64(0, value, false);
  return out;
}

/** Variable-length blob prefix (XRPL canonical). */
function blob(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 192) return Uint8Array.of(bytes.length);
  if (bytes.length <= 12480) {
    const value = bytes.length - 193;
    return Uint8Array.of(0xc0 | (value >> 8), value & 0xff);
  }
  if (bytes.length <= 918744) {
    const value = bytes.length - 12481;
    return Uint8Array.of(0xe0 | (value >> 16), (value >> 8) & 0xff, value & 0xff);
  }
  throw new Error('BLOB_TOO_LARGE');
}

function derEncode(signature: Uint8Array): Uint8Array {
  if (signature.length !== 65) throw new Error('INVALID_SIGNATURE');
  const trim = (bytes: Uint8Array): Uint8Array => {
    let index = 0;
    while (index < bytes.length - 1 && bytes[index] === 0) index += 1;
    const trimmed = bytes.slice(index);
    return (trimmed[0] ?? 0) & 0x80 ? Uint8Array.from([0, ...trimmed]) : trimmed;
  };
  const r = trim(signature.slice(0, 32));
  const s = trim(signature.slice(32, 64));
  return Uint8Array.from([
    0x30,
    0x02 + r.length + 0x02 + s.length,
    0x02,
    r.length,
    ...r,
    0x02,
    s.length,
    ...s,
  ]);
}

function accountId(address: string): Uint8Array {
  const decoded = decodeXrpAddress(address);
  if (!decoded) throw new Error('INVALID_XRP_ADDRESS');
  return decoded;
}

function fieldsBytes(fields: PaymentFields, signature?: Uint8Array): Uint8Array {
  const account = accountId(fields.account);
  const destination = accountId(fields.destination);
  if (fields.signingPublicKey.length !== 33) throw new Error('INVALID_XRP_PUBLIC_KEY');
  const out: number[] = [];
  // TransactionType = Payment (0)
  out.push(0x12, 0x00, ...u16be(0));
  // Flags = tfFullyCanonicalSig
  out.push(0x22, 0x00, 0x00, 0x00, 0x80, 0x00, 0x00, 0x00);
  // Sequence
  out.push(0x24, ...u32be(fields.sequence));
  // DestinationTag (optional)
  if (fields.destinationTag !== undefined) {
    out.push(0x2e, ...u32be(fields.destinationTag));
  }
  // LastLedgerSequence
  out.push(0x20, 0x1b, ...u32be(fields.lastLedgerSequence));
  // Amount (drops, XRP: top bit 0)
  out.push(0x61, ...u64be(fields.amountDrops));
  // Fee (drops)
  out.push(0x68, ...u64be(fields.feeDrops));
  // SigningPubKey
  out.push(0x73, ...blob(fields.signingPublicKey), ...fields.signingPublicKey);
  // TxnSignature (only in the signed blob)
  if (signature) {
    const der = derEncode(signature);
    out.push(0x74, ...blob(der), ...der);
  }
  // Account, Destination
  out.push(0x81, ...account);
  out.push(0x83, ...destination);
  return Uint8Array.from(out);
}

export function paymentSigningData(fields: PaymentFields): Uint8Array {
  return Uint8Array.from([...SIGNING_PREFIX, ...fieldsBytes(fields)]);
}

/** SHA-512Half of the signing preimage (the 32-byte digest the wallet signs). */
export function paymentSigningHash(fields: PaymentFields): Uint8Array {
  return sha512(paymentSigningData(fields)).slice(0, 32);
}

export function encodeSignedPayment(
  fields: PaymentFields,
  signature: Uint8Array,
): { txBlobHex: string; txHash: string } {
  const blobBytes = Uint8Array.from([...TRANSACTION_PREFIX, ...fieldsBytes(fields, signature)]);
  return {
    txBlobHex: bytesToHex(blobBytes),
    txHash: bytesToHex(sha512(blobBytes).slice(0, 32)),
  };
}
