/**
 * Bitcoin Mainnet address validation and output scripts.
 *
 * Accepts Native SegWit v0 P2WPKH (`bc1q…`, 20-byte program) and Taproot v1 P2TR recipients
 * (`bc1p…`, 32-byte program). Testnet/regtest HRPs (`tb`, `bcrt`) and invalid checksums are
 * rejected. Sources: BIP-173 (bech32), BIP-350 (bech32m), BIP-84 (P2WPKH).
 */
import { bech32, bech32m } from '@scure/base';

export interface DecodedBtcAddress {
  version: 0 | 1;
  program: Uint8Array;
  /** Output scriptPubKey (witness program). */
  script: Uint8Array;
}

function scriptFor(version: 0 | 1, program: Uint8Array): Uint8Array {
  const opcode = version === 0 ? 0x00 : 0x51;
  const out = new Uint8Array(2 + program.length);
  out[0] = opcode;
  out[1] = program.length;
  out.set(program, 2);
  return out;
}

export function decodeBtcAddress(address: string): DecodedBtcAddress | null {
  if (typeof address !== 'string' || address !== address.toLowerCase()) return null;
  try {
    const decoded = bech32.decode(address as `${string}1${string}`);
    if (decoded.prefix !== 'bc') return null;
    const version = decoded.words[0];
    const program = Uint8Array.from(bech32.fromWords(decoded.words.slice(1)));
    if (version === 0 && (program.length === 20 || program.length === 32)) {
      return { version: 0, program, script: scriptFor(0, program) };
    }
  } catch {
    // Fall through to bech32m (Taproot).
  }
  try {
    const decoded = bech32m.decode(address as `${string}1${string}`);
    if (decoded.prefix !== 'bc') return null;
    const version = decoded.words[0];
    const program = Uint8Array.from(bech32m.fromWords(decoded.words.slice(1)));
    if (version === 1 && program.length === 32) {
      return { version: 1, program, script: scriptFor(1, program) };
    }
  } catch {
    // Not a valid bech32m address.
  }
  return null;
}

export function isValidAddress(address: string): boolean {
  return decodeBtcAddress(address) !== null;
}

/** Native SegWit v0 scriptPubKey for a 20-byte public key hash. */
export function p2wpkhScript(publicKeyHash: Uint8Array): Uint8Array {
  if (publicKeyHash.length !== 20) throw new Error('INVALID_PUBKEY_HASH');
  return scriptFor(0, publicKeyHash);
}
