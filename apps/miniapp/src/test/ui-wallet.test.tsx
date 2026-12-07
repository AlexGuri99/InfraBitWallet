/**
 * Unlock errors, backoff notice, settings re-auth reveal, test backup and wipe.
 */
import { describe, it, expect, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MNEMONIC_12_HARDHAT, PASS } from './fixtures';
import { makeBiometry, makeVault, renderApp } from './ui-helpers';
import { secretHolder } from '../vault/secret-holder';

async function seededVault(
  options: Parameters<typeof makeVault>[0] = {},
): Promise<ReturnType<typeof makeVault>> {
  const vault = makeVault(options);
  const imported = await vault.manager.importWallet(MNEMONIC_12_HARDHAT, PASS);
  expect(imported.ok).toBe(true);
  return vault;
}

async function unlockUi(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  await screen.findByRole('heading', { name: 'Welcome back' });
  await user.type(screen.getByLabelText('PIN'), PASS);
  await user.click(screen.getByRole('button', { name: 'Unlock' }));
  await screen.findByTestId('hero-balance');
}

async function openSettings(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  await user.click(screen.getByRole('button', { name: 'Settings' }));
  await screen.findByRole('heading', { name: 'Settings', level: 1 });
}

describe('Unlock and settings', () => {
  it('shows wrong-passcode and then a rate-limit message', async () => {
    const user = userEvent.setup();
    renderApp(await seededVault());
    await screen.findByRole('heading', { name: 'Welcome back' });

    await user.type(screen.getByLabelText('PIN'), '1357');
    await user.click(screen.getByRole('button', { name: 'Unlock' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Wrong passcode');

    await user.type(screen.getByLabelText('PIN'), '1357');
    await user.click(screen.getByRole('button', { name: 'Unlock' }));
    expect(await screen.findByRole('status')).toHaveTextContent(/Too many attempts/);
    expect(screen.getByRole('button', { name: 'Unlock' })).toBeDisabled();
  });

  it('reveals the phrase only after re-authentication and clears it on leaving', async () => {
    const user = userEvent.setup();
    renderApp(await seededVault());
    await unlockUi(user);
    await openSettings(user);

    await user.click(screen.getByRole('button', { name: 'Reveal Phrase' }));
    await screen.findByRole('dialog', { name: 'Reveal recovery phrase' });
    await user.type(screen.getByLabelText('Enter your passcode to continue'), PASS);
    await user.click(screen.getByRole('button', { name: 'Reveal recovery phrase' }));
    await screen.findByRole('heading', { name: 'Your recovery phrase' });

    const node = screen.getByTestId('phrase-words');
    expect(node.textContent).toBe('');
    await user.click(screen.getByRole('button', { name: 'Show recovery phrase' }));
    await waitFor(() => {
      expect(node.textContent).not.toBe('');
    });
    const words = Array.from(node.querySelectorAll('span')).map((el) =>
      el.textContent.replace(/^\d+\.\s*/, ''),
    );

    await user.click(screen.getByRole('button', { name: 'Back' }));
    await screen.findByRole('heading', { name: 'Settings', level: 1 });
    expect(document.body.textContent).not.toContain(words.join(' '));
    expect(document.body.textContent.toLowerCase()).not.toContain('junk');
    expect(secretHolder.has()).toBe(false);
  });

  it('"Test Backup" re-runs verification without showing the phrase', async () => {
    const user = userEvent.setup();
    renderApp(await seededVault());
    await unlockUi(user);
    await openSettings(user);

    await user.click(screen.getByRole('button', { name: 'Test Backup' }));
    await user.type(screen.getByLabelText('Enter your passcode to continue'), PASS);
    await user.click(screen.getByRole('button', { name: 'Test your backup' }));
    await screen.findByRole('heading', { name: 'Check your backup' });
    expect(screen.queryByText(MNEMONIC_12_HARDHAT)).not.toBeInTheDocument();

    const words = MNEMONIC_12_HARDHAT.split(' ');
    const inputs = screen.getAllByRole('textbox');
    for (const input of inputs) {
      const label = input.closest('div')?.querySelector('label')?.textContent ?? '';
      const position = Number.parseInt(/(\d+)/.exec(label)?.[1] ?? '0', 10) - 1;
      await user.type(input, words[position] ?? '');
    }
    await user.click(screen.getByRole('button', { name: 'Verify' }));
    await screen.findByRole('heading', { name: 'Settings', level: 1 });
    expect(secretHolder.has()).toBe(false);
  });

  it('a wrong passcode in settings does not open the phrase', async () => {
    const user = userEvent.setup();
    renderApp(await seededVault());
    await unlockUi(user);
    await openSettings(user);

    await user.click(screen.getByRole('button', { name: 'Reveal Phrase' }));
    await user.type(screen.getByLabelText('Enter your passcode to continue'), '1357');
    await user.click(screen.getByRole('button', { name: 'Reveal recovery phrase' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Wrong passcode');
    expect(screen.queryByRole('heading', { name: 'Your recovery phrase' })).not.toBeInTheDocument();
    expect(secretHolder.has()).toBe(false);
  });

  it('offers no biometric unlock when the adapter reports unavailable', async () => {
    const user = userEvent.setup();
    renderApp(await seededVault());
    await screen.findByRole('heading', { name: 'Welcome back' });
    expect(
      screen.queryByRole('button', { name: 'Unlock with biometrics' }),
    ).not.toBeInTheDocument();
    await unlockUi(user);
    await openSettings(user);
    expect(screen.queryByRole('heading', { name: /Biometric unlock/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Biometrics/ }));
    expect(await screen.findByText(/unavailable on this device/i)).toBeInTheDocument();
  });

  it('shows Biometrics as available after init and explains a denied permission', async () => {
    const user = userEvent.setup();
    const openSettingsSpy = vi.fn();
    const vault = await seededVault({
      biometry: makeBiometry({
        // `available()` resolves true only after the async BiometricManager.init callback.
        available: () => Promise.resolve(true),
        requestAccess: () => Promise.resolve(false),
        openSettings: openSettingsSpy,
      }),
    });
    renderApp(vault);
    await unlockUi(user);
    await openSettings(user);
    const row = await screen.findByRole('button', { name: /Biometrics/ });
    // Available + disabled reads "Off", not "Unavailable".
    await waitFor(() => {
      expect(row).toHaveTextContent('Off');
    });
    expect(row).not.toHaveTextContent('Unavailable');

    await user.click(row);
    await user.type(screen.getByLabelText('Enter your passcode to continue'), PASS);
    await user.click(screen.getByRole('button', { name: 'Enable' }));
    expect(
      await screen.findByText(/Face ID \/ Touch ID permission was denied/),
    ).toBeInTheDocument();
    expect(openSettingsSpy).toHaveBeenCalled();
  });

  it('requests access, prompts Face ID, then stores the biometric token', async () => {
    const user = userEvent.setup();
    const calls: string[] = [];
    const vault = await seededVault({
      biometry: makeBiometry({
        available: () => Promise.resolve(true),
        requestAccess: (reason) => {
          calls.push(`request:${reason}`);
          return Promise.resolve(true);
        },
        authenticate: (reason) => {
          calls.push(`auth:${reason}`);
          // No token is stored yet, so Telegram has nothing to return on the first prompt.
          return Promise.resolve(undefined);
        },
        updateToken: (token) => {
          calls.push(token === null ? 'token:null' : 'token:set');
          return Promise.resolve(true);
        },
      }),
    });
    renderApp(vault);
    await unlockUi(user);
    await openSettings(user);

    await user.click(await screen.findByRole('button', { name: /Biometrics/ }));
    await user.type(screen.getByLabelText('Enter your passcode to continue'), PASS);
    await user.click(screen.getByRole('button', { name: 'Enable' }));

    await waitFor(async () => {
      expect(await vault.manager.hasBiometric()).toBe(true);
    });
    expect(calls).toEqual([
      'request:Enable Face ID for InfraBitWallet',
      'auth:Confirm Face ID to unlock wallet',
      'token:set',
    ]);
  });

  it('reports why biometrics is unavailable instead of a silent no-op', async () => {
    const user = userEvent.setup();
    const vault = await seededVault({
      biometry: makeBiometry({ available: () => Promise.resolve(false) }),
    });
    renderApp(vault);
    await unlockUi(user);
    await openSettings(user);

    const row = await screen.findByRole('button', { name: /Biometrics/ });
    expect(row).toHaveTextContent('Unavailable');
    await user.click(row);
    expect(
      await screen.findByText(/Biometric unlock is unavailable on this device/),
    ).toBeInTheDocument();
  });

  it('wipes the wallet after typed confirmation', async () => {
    const user = userEvent.setup();
    const vault = await seededVault();
    renderApp(vault);
    await unlockUi(user);
    await openSettings(user);

    await user.click(screen.getByRole('button', { name: 'Wipe Wallet' }));
    await user.type(screen.getByLabelText(/Type WIPE to confirm/), 'WIPE');
    await user.click(screen.getByRole('button', { name: 'Wipe' }));
    await screen.findByText('Your keys, your coins');
    expect(await vault.manager.hasVault()).toBe(false);
    expect(secretHolder.has()).toBe(false);
  });
});
