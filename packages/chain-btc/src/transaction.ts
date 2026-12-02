/**
 * Minimal P2WPKH transaction builder with BIP-143 sighash.
 *
 * The wallet signs each 32-byte sighash through `crypto-vault` and assembles the witness itself;
 * no private key is handled here. Change below dust is absorbed by `selectUtxos`.
 * Sources: BIP-143, BIP-84.
 */
import { sha256 } from '@noble/hashes/sha2';
import { ripemd160 } from '@noble/hashes/legacy';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils';
import { decodeBtcAddress, p2wpkhScript } from './address.js';
import { selectUtxos, type BtcUtxo } from './utxo.js';

const SIGHASH_ALL = 0x01;

export function doubleSha256(data: Uint8Array): Uint8Array {
  return sha256(sha256(data));
}

export function publicKeyHash(publicKey: Uint8Array): Uint8Array {
  return ripemd160(sha256(publicKey));
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function reverse(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) out[i] = bytes[bytes.length - 1 - i] ?? 0;
  return out;
}

function le32(value: number): Uint8Array {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, value >>> 0, true);
  return out;
}

function le64(value: bigint): Uint8Array {
  const out = new Uint8Array(8);
  new DataView(out.buffer).setBigUint64(0, value, true);
  return out;
}

function varint(value: number): Uint8Array {
  if (value < 0xfd) return Uint8Array.of(value);
  if (value <= 0xffff) return new Uint8Array([0xfd, value & 0xff, value >> 8]);
  const out = new Uint8Array(5);
  out[0] = 0xfe;
  new DataView(out.buffer).setUint32(1, value, true);
  return out;
}

function derEncode(signature: Uint8Array): Uint8Array {
  if (signature.length !== 65) throw new Error('INVALID_SIGNATURE');
  const trim = (bytes: Uint8Array): Uint8Array => {
    let index = 0;
    while (index < bytes.length - 1 && bytes[index] === 0) index += 1;
    const trimmed = bytes.slice(index);
    return (trimmed[0] ?? 0) & 0x80 ? concat([Uint8Array.of(0), trimmed]) : trimmed;
  };
  const r = trim(signature.slice(0, 32));
  const s = trim(signature.slice(32, 64));
  return concat([
    Uint8Array.of(0x30, 0x02 + r.length + 0x02 + s.length),
    Uint8Array.of(0x02, r.length),
    r,
    Uint8Array.of(0x02, s.length),
    s,
  ]);
}

export interface BuildP2wpkhRequest {
  utxos: readonly BtcUtxo[];
  recipient: string;
  amount: bigint;
  changeAddress: string;
  feeRate: number;
  /** Compressed public key (hex) that owns the UTXOs. */
  publicKeyHex: string;
  /** Signs one 32-byte BIP-143 sighash; returns 65-byte r||s||recovery. */
  signDigest: (sighash: Uint8Array) => Uint8Array;
}

export interface BuiltP2wpkhTransaction {
  hex: string;
  txid: string;
  fee: bigint;
  change: bigint;
  inputCount: number;
  vbytes: number;
}

export function buildP2wpkhTransaction(request: BuildP2wpkhRequest): BuiltP2wpkhTransaction {
  const recipient = decodeBtcAddress(request.recipient);
  if (!recipient) throw new Error('INVALID_BITCOIN_ADDRESS');
  const changeAddress = decodeBtcAddress(request.changeAddress);
  if (!changeAddress) throw new Error('INVALID_BITCOIN_ADDRESS');
  const publicKey = hexToBytes(request.publicKeyHex.toLowerCase());
  if (publicKey.length !== 33) throw new Error('INVALID_PUBLIC_KEY');
  const scriptCode = p2wpkhScript(publicKeyHash(publicKey));

  const selection = selectUtxos({
    utxos: request.utxos,
    amount: request.amount,
    feeRate: request.feeRate,
  });

  const outputs: Array<{ value: bigint; script: Uint8Array }> = [
    { value: request.amount, script: recipient.script },
  ];
  if (selection.change > 0n) {
    outputs.push({ value: selection.change, script: changeAddress.script });
  }

  const hashPrevouts = doubleSha256(
    concat(
      selection.inputs.map((utxo) => concat([reverse(hexToBytes(utxo.txid)), le32(utxo.vout)])),
    ),
  );
  const hashSequence = doubleSha256(concat(selection.inputs.map(() => le32(0xffffffff))));
  const hashOutputs = doubleSha256(
    concat(
      outputs.map((output) =>
        concat([le64(output.value), varint(output.script.length), output.script]),
      ),
    ),
  );

  const witnesses: Uint8Array[] = [];
  for (const [index, utxo] of selection.inputs.entries()) {
    const outpoint = concat([reverse(hexToBytes(utxo.txid)), le32(utxo.vout)]);
    const preimage = concat([
      le32(2),
      hashPrevouts,
      hashSequence,
      outpoint,
      varint(scriptCode.length),
      scriptCode,
      le64(utxo.value),
      le32(0xffffffff),
      hashOutputs,
      le32(0),
      le32(SIGHASH_ALL),
    ]);
    const sighash = doubleSha256(preimage);
    const signature = request.signDigest(sighash);
    const der = concat([derEncode(signature), Uint8Array.of(SIGHASH_ALL)]);
    witnesses[index] = concat([
      varint(2),
      varint(der.length),
      der,
      varint(publicKey.length),
      publicKey,
    ]);
  }

  const inputSer = concat(
    selection.inputs.map((utxo) =>
      concat([reverse(hexToBytes(utxo.txid)), le32(utxo.vout), varint(0), le32(0xffffffff)]),
    ),
  );
  const outputSer = concat(
    outputs.map((output) =>
      concat([le64(output.value), varint(output.script.length), output.script]),
    ),
  );

  const version = le32(2);
  const locktime = le32(0);
  const unsigned = concat([
    version,
    varint(selection.inputs.length),
    inputSer,
    varint(outputs.length),
    outputSer,
    locktime,
  ]);
  const txid = bytesToHex(reverse(doubleSha256(unsigned)));

  const witnessSer = concat(witnesses);
  const signed = concat([
    version,
    Uint8Array.of(0x00, 0x01),
    varint(selection.inputs.length),
    inputSer,
    varint(outputs.length),
    outputSer,
    witnessSer,
    locktime,
  ]);

  return {
    hex: bytesToHex(signed),
    txid,
    fee: selection.fee,
    change: selection.change,
    inputCount: selection.inputs.length,
    vbytes: selection.vbytes,
  };
}
