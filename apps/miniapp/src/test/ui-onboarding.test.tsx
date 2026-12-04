/**
 * Onboarding component tests: Create (phrase -> PIN), Import (single recovery-phrase textarea)
 * and the security invariant that no phrase survives the flow.
 */
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { makeVault, renderApp } from './ui-helpers';
import { secretHolder } from '../vault/secret-holder';

const PASS = '2580';

// The real App reads `/api/ton/config`; jsdom has no network, so pin the testnet config these
// flows assert instead of leaning on the (now mainnet) offline fallback.
beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn((input: string) => {
      if (input.includes('/api/ton/config')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              network: 'testnet',
              swapEnabled: false,
              stakingEnabled: false,
              swapFeeBps: 0,
              referralConfigured: false,
              maintenanceBanner: null,
              signingDisabled: false,
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          ),
        );
      }
      return Promise.reject(new Error('offline'));
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});
const MNEMONIC_12 = 'test test test test test test test test test test test junk';

function phraseWords(): string[] {
  return Array.from(screen.getByTestId('phrase-words').querySelectorAll('[data-role="word"]')).map(
    (el) => el.textContent,
  );
}

async function answerBackupQuiz(
  user: ReturnType<typeof userEvent.setup>,
  words: string[],
): Promise<void> {
  await screen.findByRole('heading', { name: 'Check your backup' });
  const inputs = screen.getAllByRole('textbox');
  for (const input of inputs) {
    const label = input.closest('div')?.querySelector('label')?.textContent ?? '';
    const position = Number.parseInt(/(\d+)/.exec(label)?.[1] ?? '0', 10) - 1;
    await user.type(input, words[position] ?? '');
  }
  await user.click(screen.getByRole('button', { name: 'Verify' }));
}

async function openImport(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  await user.click(await screen.findByRole('button', { name: 'Import a wallet' }));
  await user.click(await screen.findByRole('button', { name: /Secret Words/ }));
  await screen.findByRole('heading', { name: 'Import a wallet' });
}

async function createToPasscode(user: ReturnType<typeof userEvent.setup>): Promise<string[]> {
  await user.click(await screen.findByRole('button', { name: 'Create a wallet' }));
  await screen.findByRole('heading', { name: 'Your recovery phrase' });
  expect(screen.getByTestId('phrase-words').textContent).toBe('');

  await user.click(screen.getByRole('button', { name: 'Show recovery phrase' }));
  await waitFor(() => {
    expect(phraseWords().length).toBeGreaterThan(0);
  });
  const words = phraseWords();
  expect(words).toHaveLength(24);

  const next = screen.getByRole('button', { name: 'Next' });
  expect(next).toBeEnabled();
  await user.click(next);

  // Mandatory 3-word backup verification before the vault can be sealed.
  await answerBackupQuiz(user, words);
  await screen.findByRole('heading', { name: 'Set a passcode' });
  return words;
}

describe('Onboarding: create', () => {
  it('warns about local data, never asks for the phrase, and has no wallet-type selector', async () => {
    renderApp(makeVault());
    expect(await screen.findByText('Your keys, your coins')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('InfraBitWallet');
    expect(screen.getByText(/self-custodial/)).toBeInTheDocument();
    expect(screen.getByText(/We will never ask for your recovery phrase/)).toBeInTheDocument();
    expect(screen.getByText(/may clear local data/)).toBeInTheDocument();
    expect(screen.queryByText('Wallet type')).not.toBeInTheDocument();
  });

  it('phrase is hidden until revealed, then Next leads to the mandatory 3-word quiz', async () => {
    const user = userEvent.setup();
    renderApp(makeVault());
    await user.click(await screen.findByRole('button', { name: 'Create a wallet' }));
    await screen.findByRole('heading', { name: 'Your recovery phrase' });
    expect(screen.getByText(/Step 1 of 2/)).toBeInTheDocument();
    expect(screen.getByTestId('phrase-words').textContent).toBe('');
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Show recovery phrase' }));
    await waitFor(() => {
      expect(phraseWords()).toHaveLength(24);
    });
    expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await screen.findByRole('heading', { name: 'Check your backup' });
    expect(screen.getAllByRole('textbox')).toHaveLength(3);
  });

  it('creates the wallet after phrase + PIN and clears the phrase', async () => {
    const user = userEvent.setup();
    renderApp(makeVault());
    const words = await createToPasscode(user);

    expect(screen.getByText(/Enter a 4-digit PIN/)).toBeInTheDocument();
    await user.type(screen.getByLabelText('PIN', { exact: true }), PASS);
    await user.type(screen.getByLabelText('Confirm PIN'), PASS);
    expect(screen.getByRole('status')).toHaveTextContent(/Requirements met/);
    await user.click(screen.getByRole('button', { name: 'Continue' }));

    await screen.findByTestId('hero-balance', {}, { timeout: 10_000 });
    await user.click(screen.getByRole('button', { name: 'Deposit' }));
    // v1 deposit is TON-only: no TRON/EVM addresses can be shown to receive funds.
    expect(screen.getByTestId('address-TON')).toHaveTextContent(/^0Q/);
    expect(screen.queryByTestId('address-EVM')).not.toBeInTheDocument();
    expect(screen.queryByTestId('address-TRON')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.queryByTestId('phrase-words')).not.toBeInTheDocument();
    expect(document.body.textContent).not.toContain(words.join(' '));
    expect(secretHolder.has()).toBe(false);
    const dump = `${JSON.stringify(localStorage)}\n${JSON.stringify(sessionStorage)}`;
    expect(dump).not.toContain(words[0] ?? 'never');
  }, 30_000);

  it('shows the device-secret PIN requirements and accepts a 4-digit PIN', async () => {
    const user = userEvent.setup();
    renderApp(makeVault({ secure: true }));
    await createToPasscode(user);
    expect(screen.getByText(/Enter a 4-digit PIN/)).toBeInTheDocument();
    await user.type(screen.getByLabelText('PIN', { exact: true }), '2580');
    await user.type(screen.getByLabelText('Confirm PIN'), '2580');
    expect(screen.getByRole('status')).toHaveTextContent(/Requirements met/);
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await screen.findByTestId('hero-balance', {}, { timeout: 10_000 });
  });

  it('rejects a trivial PIN when a device secret exists', async () => {
    const user = userEvent.setup();
    renderApp(makeVault({ secure: true }));
    await createToPasscode(user);
    await user.type(screen.getByLabelText('PIN', { exact: true }), '1234');
    await user.type(screen.getByLabelText('Confirm PIN'), '1234');
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/too easy to guess/);
  });

  it('rejects a non-4-digit PIN and stays on the passcode step', async () => {
    const user = userEvent.setup();
    renderApp(makeVault());
    await createToPasscode(user);
    await user.type(screen.getByLabelText('PIN', { exact: true }), '123');
    await user.type(screen.getByLabelText('Confirm PIN'), '123');
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/4-digit PIN/);
    expect(screen.getByRole('heading', { name: 'Set a passcode' })).toBeInTheDocument();
  });
});

describe('Onboarding: import', () => {
  it('imports a 12-word phrase typed into the single textarea', async () => {
    const user = userEvent.setup();
    renderApp(makeVault());
    await openImport(user);

    const phrase = screen.getByLabelText('Enter your Secret Recovery Phrase');
    expect(phrase.tagName).toBe('TEXTAREA');
    expect(phrase).toHaveAttribute('rows', '4');
    expect(screen.getByTestId('import-word-count')).toHaveTextContent('0 / 12 or 24 words');

    fireEvent.change(phrase, { target: { value: MNEMONIC_12 } });
    expect(screen.getByTestId('import-word-count')).toHaveTextContent('12 / 12 or 24 words');

    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await screen.findByRole('heading', { name: 'Set a passcode' });
    await user.type(screen.getByLabelText('PIN', { exact: true }), PASS);
    await user.type(screen.getByLabelText('Confirm PIN'), PASS);
    await user.click(screen.getByRole('button', { name: 'Import' }));

    await screen.findByTestId('hero-balance', {}, { timeout: 10_000 });
    await user.click(screen.getByRole('button', { name: 'Deposit' }));
    expect(screen.getByTestId('address-TON')).toHaveTextContent(/^0Q/);
    expect(screen.queryByTestId('address-EVM')).not.toBeInTheDocument();
    expect(secretHolder.has()).toBe(false);
  });

  it('normalizes whitespace and case before validating the phrase', async () => {
    const user = userEvent.setup();
    renderApp(makeVault());
    await openImport(user);
    const phrase = screen.getByLabelText('Enter your Secret Recovery Phrase');

    fireEvent.change(phrase, {
      target: { value: `  ${MNEMONIC_12.toUpperCase().replace(/ /g, '\n\t')}  ` },
    });
    expect(screen.getByTestId('import-word-count')).toHaveTextContent('12 / 12 or 24 words');

    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await screen.findByRole('heading', { name: 'Set a passcode' });
  });

  it('fills the textarea from the Paste button', async () => {
    const user = userEvent.setup();
    renderApp(makeVault());
    await openImport(user);
    const readText = vi.fn().mockResolvedValue(`  ${MNEMONIC_12.replace(/ /g, '   ')}  `);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { readText },
    });
    try {
      await user.click(screen.getByRole('button', { name: 'Paste' }));
      await waitFor(() => {
        expect(
          screen.getByLabelText<HTMLTextAreaElement>('Enter your Secret Recovery Phrase'),
        ).toHaveValue(MNEMONIC_12);
      });
      expect(screen.getByTestId('import-word-count')).toHaveTextContent('12 / 12 or 24 words');
    } finally {
      Reflect.deleteProperty(navigator, 'clipboard');
    }
  });

  it('explains a blocked clipboard instead of failing silently', async () => {
    const user = userEvent.setup();
    renderApp(makeVault());
    await openImport(user);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { readText: vi.fn().mockRejectedValue(new Error('denied')) },
    });
    try {
      await user.click(screen.getByRole('button', { name: 'Paste' }));
      expect(await screen.findByRole('status')).toHaveTextContent(/Clipboard access was blocked/);
    } finally {
      Reflect.deleteProperty(navigator, 'clipboard');
    }
  });

  it('rejects an invalid phrase without echoing words', async () => {
    const user = userEvent.setup();
    renderApp(makeVault());
    await openImport(user);
    const phrase = screen.getByLabelText('Enter your Secret Recovery Phrase');
    fireEvent.change(phrase, {
      target: {
        value:
          'zzsecretzz abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about',
      },
    });
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).not.toContain('zzsecretzz');
    expect(screen.getByLabelText('Enter your Secret Recovery Phrase').className).toContain(
      'border-negative',
    );
    expect(screen.getByRole('heading', { name: 'Import a wallet' })).toBeInTheDocument();
  });

  it('rejects a phrase that is not 12 or 24 words', async () => {
    const user = userEvent.setup();
    renderApp(makeVault());
    await openImport(user);
    fireEvent.change(screen.getByLabelText('Enter your Secret Recovery Phrase'), {
      target: { value: 'test test test' },
    });
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/12 or 24 words/);
  });
});
