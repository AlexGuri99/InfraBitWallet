import { describe, expect, it } from 'vitest';
import {
  createAssociatedTokenAccountIdempotentInstruction,
  splTransferCheckedInstruction,
  systemTransferInstruction,
} from './instructions.js';
import { ASSOCIATED_TOKEN_PROGRAM_ID, TOKEN_PROGRAM_ID } from './constants.js';
import { deriveAssociatedTokenAddress } from './pda.js';
import { isValidAddress } from './address.js';

const OWNER = 'Fg6PaFpoGXkYsidMpWTK6W2BeZ7FEfcYkg476zPFsLnS';
const RECIPIENT = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM';
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

function hex(bytes: Uint8Array): string {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

describe('instruction building', () => {
  it('builds SystemProgram::transfer for 1 SOL', () => {
    const instruction = systemTransferInstruction(OWNER, RECIPIENT, 1_000_000_000n);
    expect(instruction.programId).toBe('11111111111111111111111111111111');
    expect(instruction.keys.map((key) => key.pubkey)).toEqual([OWNER, RECIPIENT]);
    expect(instruction.keys[0]?.isSigner).toBe(true);
    // u32 LE discriminator 2 followed by u64 LE lamports.
    expect(hex(instruction.data)).toBe('0200000000ca9a3b00000000');
  });

  it('builds TransferChecked with the canonical selector and decimals', () => {
    const ata = deriveAssociatedTokenAddress(OWNER, USDC);
    const destination = deriveAssociatedTokenAddress(RECIPIENT, USDC);
    const instruction = splTransferCheckedInstruction(ata, USDC, destination, OWNER, 1_500_000n, 6);
    expect(instruction.programId).toBe(TOKEN_PROGRAM_ID);
    expect(instruction.keys.map((key) => key.pubkey)).toEqual([ata, USDC, destination, OWNER]);
    expect(instruction.keys[3]?.isSigner).toBe(true);
    expect(instruction.data[0]).toBe(12);
    expect(instruction.data[9]).toBe(6);
    expect(hex(instruction.data.slice(1, 9))).toBe('60e3160000000000');
  });

  it('builds idempotent ATA creation with the expected accounts', () => {
    const ata = deriveAssociatedTokenAddress(RECIPIENT, USDC);
    const instruction = createAssociatedTokenAccountIdempotentInstruction(
      OWNER,
      ata,
      RECIPIENT,
      USDC,
    );
    expect(instruction.programId).toBe(ASSOCIATED_TOKEN_PROGRAM_ID);
    expect([...instruction.data]).toEqual([1]);
    expect(instruction.keys.map((key) => key.pubkey)).toEqual([
      OWNER,
      ata,
      RECIPIENT,
      USDC,
      '11111111111111111111111111111111',
      TOKEN_PROGRAM_ID,
    ]);
  });

  it('rejects invalid addresses and amounts', () => {
    expect(() => systemTransferInstruction('nope', RECIPIENT, 1n)).toThrow(
      'INVALID_SOLANA_ADDRESS',
    );
    expect(() => systemTransferInstruction(OWNER, RECIPIENT, 0n)).toThrow('INVALID_AMOUNT');
  });
});

describe('associated token address derivation', () => {
  it('is deterministic, mint-specific and a valid 32-byte address', () => {
    const a = deriveAssociatedTokenAddress(OWNER, USDC);
    const b = deriveAssociatedTokenAddress(OWNER, USDC);
    expect(a).toBe(b);
    expect(isValidAddress(a)).toBe(true);
    expect(
      deriveAssociatedTokenAddress(OWNER, 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB'),
    ).not.toBe(a);
    expect(deriveAssociatedTokenAddress(RECIPIENT, USDC)).not.toBe(a);
  });
});
