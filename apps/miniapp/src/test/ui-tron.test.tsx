/**
 * TRON UI: asset rows and badge rules, Deposit reveal and the Send flow end-to-end through the
 * vault session (sign) and the TRON proxy (estimate/broadcast).
 */
import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { InMemoryStorage, VaultManager } from '@onezerowallet/crypto-vault';
import { renderWithProviders } from './ui-helpers';
import { MNEMONIC_12_HARDHAT, PASS } from './fixtures';
import { tronAssetView, assetNetworkTitle } from '../ui/asset';
import { DepositScreen } from '../ui/deposit';
import { TronSendScreen, isValidTronAddress } from '../ui/send-tron';
import { TRON_USDT_CONTRACT, type TronApi, type TronPortfolioApi } from '../tron/api';

const FAST = { argon2TimeCost: 2, argon2MemoryCost: 19456, argon2Parallelism: 1 };
const ADDRESS = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
const TO = 'TNXoiAJ3dct8Fjg4M9fkLFh9S2v9TXc32G';
const TXID = 'e'.repeat(64);

function portfolio(): TronPortfolioApi {
  return {
    address: ADDRESS,
    network: 'mainnet',
    balanceRaw: '1500000',
    balance: '1.5',
    assets: [
      {
        assetId: 'native',
        symbol: 'TRX',
        name: 'TRON',
        decimals: 6,
        standard: 'native',
        balanceRaw: '1500000',
        balance: '1.5',
        usdValue: 0.45,
      },
      {
        assetId: TRON_USDT_CONTRACT,
        symbol: 'USDT',
        name: 'Tether USD',
        decimals: 6,
        standard: 'trc20',
        balanceRaw: '2500000',
        balance: '2.5',
        usdValue: 2.5,
      },
    ],
    totalUsd: 2.95,
    updatedAt: 1,
    source: 'trongrid',
  };
}

async function manager(): Promise<VaultManager> {
  const manager = new VaultManager({ sealStorage: new InMemoryStorage(), config: FAST });
  const imported = await manager.importWallet(MNEMONIC_12_HARDHAT, PASS);
  expect(imported.ok).toBe(true);
  expect((await manager.unlock(PASS)).success).toBe(true);
  return manager;
}

describe('TRON asset rows', () => {
  it('renders TRX without a cutout badge and USDT with the TRON badge', () => {
    const rows = tronAssetView(portfolio());
    const trx = rows.find((row) => row.symbol === 'TRX');
    const usdt = rows.find((row) => row.symbol === 'USDT');
    expect(trx).toMatchObject({ chain: 'tron', standard: 'native', showChainBadge: false });
    expect(usdt).toMatchObject({ chain: 'tron', standard: 'tron', showChainBadge: true });
    expect(usdt?.chainBadge).toBe('TRON');
    expect(rows.map((row) => row.testId)).toEqual(['asset-TRX-TRON', 'asset-USDT-TRON']);
    expect(trx?.usdValue).toBeCloseTo(0.45, 6);
    expect(usdt?.usdValue).toBeCloseTo(2.5, 6);
  });

  it('uses the Title Case Tron network label', () => {
    expect(assetNetworkTitle({ chain: 'tron' })).toEqual({ key: 'tron', label: 'Tron' });
  });

  it('validates T… addresses', () => {
    expect(isValidTronAddress(ADDRESS)).toBe(true);
    expect(isValidTronAddress('0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed')).toBe(false);
  });
});

describe('TRON deposit', () => {
  it('shows the T… address and its QR label', async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <DepositScreen
        tonAddress="UQBmn0C-ziiDxxvjpyr-gtmQs76U0eQNUOj9XM0yIufV_fO0"
        tronAddress={ADDRESS}
        onBack={() => {}}
      />,
    );
    await user.click(screen.getByTestId('receive-tab-tron'));
    expect(await screen.findByTestId('address-TRON')).toHaveTextContent(ADDRESS);
    expect(screen.getByLabelText('QR code for TRON address')).toBeInTheDocument();
  });
});

describe('TRON send', () => {
  it('estimates, signs in the vault and broadcasts a TRX transfer', async () => {
    const user = userEvent.setup();
    const vault = await manager();
    const info = vault.getSession()?.getPublicInfo(0);
    if (!info?.tron) throw new Error('missing tron account');
    const estimate = vi.fn(() =>
      Promise.resolve({
        transaction: { txID: TXID, raw_data_hex: '0a01' },
        feeLimitSun: '0',
        feeEstimateSun: '150000',
        feeKind: 'energy' as const,
        network: 'mainnet' as const,
      }),
    );
    const broadcast = vi.fn(() => Promise.resolve({ txId: TXID }));
    const api: TronApi = {
      getPortfolio: () => Promise.resolve(portfolio()),
      getActivity: () => Promise.resolve([]),
      estimate,
      broadcast,
    };
    const onSubmitted = vi.fn();
    renderWithProviders(
      <TronSendScreen
        manager={vault}
        info={info}
        assets={tronAssetView(portfolio())}
        api={api}
        onBack={() => {}}
        onSubmitted={onSubmitted}
      />,
    );

    await user.type(screen.getByLabelText('Recipient'), TO);
    await user.type(screen.getByTestId('tron-send-amount'), '0.5');
    await user.click(screen.getByRole('button', { name: 'Review transfer' }));

    expect(await screen.findByRole('heading', { name: 'Review' })).toBeInTheDocument();
    // The review shows the estimated burn, not a blanket 30 TRX cap.
    expect(screen.getByText(/~0\.15 TRX/)).toBeInTheDocument();
    expect(estimate).toHaveBeenCalledWith(
      expect.objectContaining({
        address: info.tron.address,
        to: TO,
        assetId: 'native',
        amountRaw: '500000',
      }),
    );

    await user.click(screen.getByRole('button', { name: 'Confirm & Send' }));
    expect(await screen.findByRole('heading', { name: 'Submitted' })).toBeInTheDocument();
    expect(broadcast).toHaveBeenCalledTimes(1);
    const [signed] = broadcast.mock.calls[0] as unknown as [{ signature: string[]; txID: string }];
    expect(signed.txID).toBe(TXID);
    expect(signed.signature).toHaveLength(1);
    expect(signed.signature[0]).toMatch(/^[0-9a-f]{130}$/i);
    await waitFor(() => {
      expect(onSubmitted).toHaveBeenCalledTimes(1);
    });
    const item = onSubmitted.mock.calls[0]?.[0] as {
      chainId: string;
      status: string;
      symbol: string;
    };
    expect(item).toMatchObject({ chainId: 'tron', status: 'pending', symbol: 'TRX' });
  });

  it('rejects an invalid recipient without calling the estimator', async () => {
    const user = userEvent.setup();
    const vault = await manager();
    const info = vault.getSession()?.getPublicInfo(0);
    if (!info?.tron) throw new Error('missing tron account');
    const estimate = vi.fn();
    renderWithProviders(
      <TronSendScreen
        manager={vault}
        info={info}
        assets={tronAssetView(portfolio())}
        api={{
          getPortfolio: () => Promise.resolve(portfolio()),
          getActivity: () => Promise.resolve([]),
          estimate,
          broadcast: () => Promise.reject(new Error('not used')),
        }}
        onBack={() => {}}
      />,
    );
    await user.type(screen.getByLabelText('Recipient'), '0x1234');
    await user.type(screen.getByTestId('tron-send-amount'), '1');
    await user.click(screen.getByRole('button', { name: 'Review transfer' }));
    expect(await screen.findByText('Enter a valid TRON address')).toBeInTheDocument();
    expect(estimate).not.toHaveBeenCalled();
  });
});
