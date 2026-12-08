/**
 * Cross-chain swap option mapping: STON.fi/TonAPI label Tether `USD₮`, which must still map to
 * the server's `ton:usdt` registry entry (not to a TON-only `ton:<master>` swap id), and the
 * canonical jetton is always offered so it can be bought and cross-chained.
 */
import { describe, expect, it } from 'vitest';
import { InMemoryStorage, VaultManager } from '@onezerowallet/crypto-vault';
import type { PublicAccountInfo } from '@onezerowallet/crypto-vault';
import { buildSwapAssets, MAINNET_USDT_ADDRESS } from '../swap/assets';
import type { AssetView } from '../ui/asset';
import { MNEMONIC_12_HARDHAT, PASS } from './fixtures';

const FAST = { argon2TimeCost: 2, argon2MemoryCost: 19456, argon2Parallelism: 1 };

async function account(): Promise<PublicAccountInfo> {
  const manager = new VaultManager({ sealStorage: new InMemoryStorage(), config: FAST });
  const imported = await manager.importWallet(MNEMONIC_12_HARDHAT, PASS, {
    accountType: 'bip39-multichain',
  });
  expect(imported.ok).toBe(true);
  expect((await manager.unlock(PASS)).success).toBe(true);
  const info = manager.getSession()?.getPublicInfo(0);
  if (!info) throw new Error('missing public info');
  return info;
}

function tonView(overrides: Partial<AssetView> & { id: string; symbol: string }): AssetView {
  const native = overrides.id === 'ton';
  return {
    key: `ton-${overrides.id}`,
    name: overrides.symbol,
    decimals: native ? 9 : 6,
    standard: native ? 'native' : 'jetton',
    balanceRaw: '1000000',
    balance: '1',
    usdValue: null,
    chain: 'ton',
    badge: 'TON',
    live: true,
    trust: 'verified',
    testId: `asset-${overrides.id}`,
    ...overrides,
  };
}

async function options(tonAssets: AssetView[]) {
  const info = await account();
  return buildSwapAssets({
    info,
    network: 'testnet',
    tonAssets,
    evmAssets: [],
    solAssets: [],
    btcBalanceRaw: null,
    btcUsd: null,
    xrpBalanceRaw: null,
    xrpUsd: null,
    tronAssets: [],
  });
}

describe('buildSwapAssets', () => {
  it('maps a TON jetton labelled USD₮ onto the cross-chain USDT entry', async () => {
    const list = await options([
      tonView({ id: 'ton', symbol: 'TON' }),
      tonView({ id: MAINNET_USDT_ADDRESS, symbol: 'USD₮', standard: 'jetton' }),
    ]);
    const usdt = list.find((asset) => asset.symbol === 'USD₮');
    expect(usdt).toMatchObject({
      swapId: 'ton:usdt',
      chain: 'ton',
      symbol: 'USD₮',
      decimals: 6,
      crossChain: true,
    });
    // Exactly one TON USDT row: the held canonical jetton is not duplicated.
    expect(
      list.filter((asset) => asset.chain === 'ton' && asset.swapId === 'ton:usdt'),
    ).toHaveLength(1);
  });

  it('always offers canonical USDT on TON so it can be bought and bridged', async () => {
    const list = await options([tonView({ id: 'ton', symbol: 'TON' })]);
    const usdt = list.find((asset) => asset.chain === 'ton' && asset.swapId === 'ton:usdt');
    expect(usdt).toMatchObject({
      symbol: 'USD₮',
      decimals: 6,
      assetId: MAINNET_USDT_ADDRESS,
      balanceRaw: '0',
      crossChain: true,
    });
  });
});
