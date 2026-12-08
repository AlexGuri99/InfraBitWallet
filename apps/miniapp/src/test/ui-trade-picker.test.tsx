/**
 * Trade asset picker: branded trigger, coin group headers in volume-rank order, and one row per
 * chain variant. Multi-chain coins are grouped so `USD₮ · ton` and `USDT · bsc` sit together.
 */
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { SwapAssetOption } from '../swap/assets';
import { TradeAssetPicker } from '../ui/trade-asset-picker';

function asset(
  chain: SwapAssetOption['chain'],
  symbol: string,
  assetId = 'native',
): SwapAssetOption {
  const key = `${chain}:${assetId}:${symbol}`;
  return {
    swapId: key,
    key,
    chain,
    symbol,
    decimals: 6,
    balanceRaw: '1000000',
    usdValue: null,
    assetId,
    address: 'addr',
    crossChain: true,
  };
}

const ASSETS: SwapAssetOption[] = [
  asset('bsc', 'USDT', '0xusdt-bsc'),
  asset('ton', 'USD₮', '0:usdt'),
  asset('ton', 'TON'),
  asset('bitcoin', 'BTC'),
  asset('ethereum', 'USDC', '0xusdc'),
];

describe('TradeAssetPicker', () => {
  it('opens the grouped listbox in market-rank order and selects an asset', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <TradeAssetPicker
        testId="trade-from"
        label="You sell asset"
        value="ton:0:usdt:USD₮"
        assets={ASSETS}
        onChange={onChange}
      />,
    );

    const trigger = screen.getByTestId('trade-from');
    // The trigger carries the selected label and a branded token mark.
    expect(trigger).toHaveTextContent('USD₮ · ton');
    expect(trigger.querySelector('svg.web3icons')).not.toBeNull();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    await user.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');

    const listbox = screen.getByRole('listbox', { name: 'You sell asset options' });
    const headers = within(listbox)
      .getAllByRole('group')
      .map((group) => group.getAttribute('aria-label'));
    expect(headers).toEqual(['TON', 'USDT', 'BTC', 'USDC']);

    // Both USDT variants are in the one USDT group, TON first.
    const usdtGroup = within(listbox).getByRole('group', { name: 'USDT' });
    const rows = within(usdtGroup).getAllByRole('option');
    expect(rows.map((row) => row.textContent)).toEqual(['USD₮ · ton', 'USDT · bsc']);

    await user.click(screen.getByTestId('trade-from-option-bsc:0xusdt-bsc:USDT'));
    expect(onChange).toHaveBeenCalledWith('bsc:0xusdt-bsc:USDT');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('closes on Escape without changing the selection', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <TradeAssetPicker
        testId="trade-to"
        label="You buy asset"
        value="ton:native:TON"
        assets={ASSETS}
        onChange={onChange}
      />,
    );
    await user.click(screen.getByTestId('trade-to'));
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });
});
