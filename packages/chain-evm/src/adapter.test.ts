import { describe, expect, it } from 'vitest';
import { secp256k1 } from '@noble/curves/secp256k1';
import { hexToBytes } from '@noble/hashes/utils';
import { parseTransaction, recoverTransactionAddress, type Hex } from 'viem';
import type { ChainSigner, ChainTransferRequest } from '@onezerowallet/core';
import { EvmChainAdapter, type EvmTransferContext } from './adapter.js';
import type { EvmPortfolio } from './types.js';

const TEST_PRIVATE_KEY = hexToBytes(
  'ac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80',
);
const TEST_ADDRESS = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
const RECIPIENT = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed';

const signer: ChainSigner = {
  signDigest(chainId, accountIndex, digest) {
    if (chainId !== 'evm' || accountIndex !== 0) return { ok: false, error: 'invalid_chain' };
    const signature = secp256k1.sign(digest, TEST_PRIVATE_KEY, { lowS: true });
    const out = new Uint8Array(65);
    out.set(signature.toBytes('compact'), 0);
    out[64] = signature.recovery;
    return { ok: true, signature: out };
  },
};

const context: EvmTransferContext = {
  network: 'ethereum',
  chainId: 1,
  from: TEST_ADDRESS,
  nonce: 3,
  gasLimit: 21_000n,
  maxFeePerGas: 30_000_000_000n,
  maxPriorityFeePerGas: 1_000_000_000n,
};

const nativeRequest: ChainTransferRequest = {
  from: TEST_ADDRESS,
  to: RECIPIENT,
  amountRaw: '1000000000000000',
  assetId: 'ethereum:native',
};

const portfolio: EvmPortfolio = {
  address: TEST_ADDRESS,
  networks: [
    {
      network: 'ethereum',
      chainId: 1,
      address: TEST_ADDRESS,
      assets: [
        {
          network: 'ethereum',
          assetId: 'native',
          symbol: 'ETH',
          name: 'Ether',
          decimals: 18,
          standard: 'native',
          balanceRaw: '1000000000000000000',
          balance: '1',
          priceUsd: 2000,
          usdValue: 2000,
          pinned: true,
        },
      ],
      totalUsd: 2000,
      updatedAt: 1,
    },
  ],
  failedNetworks: [],
  totalUsd: 2000,
  updatedAt: 1,
};

function adapter(overrides: Parameters<typeof makeAdapter>[0] = {}): EvmChainAdapter {
  return makeAdapter(overrides);
}

function makeAdapter(
  options: {
    provider?: boolean;
    broadcast?: boolean;
    context?: boolean;
    estimate?: boolean;
  } = {},
): EvmChainAdapter {
  return new EvmChainAdapter({
    ...(options.provider === false
      ? {}
      : {
          provider: {
            getPortfolio: () => Promise.resolve(portfolio),
            getActivity: () => Promise.resolve([]),
          },
        }),
    ...(options.context === false ? {} : { accountContext: () => context }),
    ...(options.estimate === false
      ? {}
      : {
          estimateFee: () =>
            Promise.resolve({
              network: 'ethereum' as const,
              chainId: 1,
              nonce: 3,
              gasLimit: '21000',
              maxFeePerGas: '30000000000',
              maxPriorityFeePerGas: '1000000000',
              estimatedFeeRaw: '630000000000000',
              nativeSymbol: 'ETH',
              usdValue: 1.26,
            }),
        }),
    ...(options.broadcast === false
      ? {}
      : {
          broadcastRawTransaction: (_raw: Hex) =>
            Promise.resolve({ txHash: `0x${'ab'.repeat(32)}` }),
        }),
  });
}

describe('EvmChainAdapter', () => {
  it('reports EVM metadata without hardcoding TON', () => {
    const evm = adapter();
    expect(evm.metadata.id).toBe('evm');
    expect(evm.metadata.family).toBe('evm');
    expect(evm.metadata.nativeSymbol).toBe('ETH');
    expect(evm.metadata.capabilities.send).toBe(true);
    expect(evm.metadata.capabilities.swap).toBe(false);
  });

  it('validates and normalizes addresses', () => {
    const evm = adapter();
    expect(evm.validateAddress(TEST_ADDRESS.toLowerCase())).toEqual({
      valid: true,
      normalized: TEST_ADDRESS,
      warnings: [],
    });
    expect(evm.validateAddress('0x1234').valid).toBe(false);
  });

  it('fails closed without a read provider', async () => {
    const evm = adapter({ provider: false });
    await expect(evm.getPortfolio(TEST_ADDRESS)).rejects.toThrow('READ_PROVIDER_REQUIRED');
    await expect(evm.getActivity(TEST_ADDRESS)).rejects.toThrow('READ_PROVIDER_REQUIRED');
  });

  it('maps a multi-network portfolio into the chain-agnostic shape', async () => {
    const result = await adapter().getPortfolio(TEST_ADDRESS);
    expect(result.chainId).toBe('evm');
    expect(result.totalUsd).toBe(2000);
    expect(result.assets[0]?.assetId).toBe('ethereum:native');
  });

  it('builds a human-readable summary and context', async () => {
    const draft = await adapter().buildTransfer(nativeRequest);
    expect(draft.chainId).toBe('evm');
    expect(draft.summary).toBe(`Send 0.001 ETH on Ethereum to ${RECIPIENT}`);
    expect(draft.context).toEqual(context);
  });

  it('rejects tokens outside the curated allowlist', async () => {
    await expect(
      adapter().buildTransfer({
        ...nativeRequest,
        assetId: 'ethereum:0x1111111111111111111111111111111111111111',
      }),
    ).rejects.toThrow('TOKEN_NOT_ALLOWLISTED');
  });

  it('fails closed without a signing context', async () => {
    await expect(adapter({ context: false }).buildTransfer(nativeRequest)).rejects.toThrow(
      'ACCOUNT_CONTEXT_REQUIRED',
    );
  });

  it('signs an EIP-1559 transaction that recovers to the derived address', async () => {
    const evm = adapter();
    const draft = await evm.buildTransfer(nativeRequest);
    const signed = await evm.signTransfer(draft, signer);
    expect(signed.chainId).toBe('evm');
    expect(signed.payload.startsWith('0x02')).toBe(true);
    const recovered = await recoverTransactionAddress({
      serializedTransaction: signed.payload as `0x02${string}`,
    });
    expect(recovered).toBe(TEST_ADDRESS);
    const parsed = parseTransaction(signed.payload as Hex);
    expect(parsed.chainId).toBe(1);
    expect(parsed.to?.toLowerCase()).toBe(RECIPIENT.toLowerCase());
    expect(parsed.value).toBe(1_000_000_000_000_000n);
  });

  it('broadcasts and derives the explorer URL from the signed chain id', async () => {
    const evm = adapter();
    const signed = await evm.signTransfer(await evm.buildTransfer(nativeRequest), signer);
    const result = await evm.broadcast(signed);
    expect(result.txHash).toBe(`0x${'ab'.repeat(32)}`);
    expect(result.explorerUrl).toBe(`https://etherscan.io/tx/0x${'ab'.repeat(32)}`);
  });

  it('fails closed without a broadcaster', async () => {
    const evm = adapter({ broadcast: false });
    const signed = await evm.signTransfer(await evm.buildTransfer(nativeRequest), signer);
    await expect(evm.broadcast(signed)).rejects.toThrow('BROADCAST_NOT_CONFIGURED');
  });

  it('estimates fees through the injected estimator', async () => {
    const estimate = await adapter().estimateFee(nativeRequest);
    expect(estimate.nativeAssetAmount).toBe(630_000_000_000_000n);
    expect(estimate.breakdown['gasLimit']).toBe(21_000n);
  });
});
