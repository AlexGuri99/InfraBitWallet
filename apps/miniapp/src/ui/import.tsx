/**
 * Import, step 1: the recovery phrase as ONE MetaMask-style textarea.
 *
 * The phrase lives in the uncontrolled DOM textarea only; React state holds the derived word
 * count, invalid-word list and the advanced toggle — never a word. Every value is normalized
 * (`trim().toLowerCase().split(/\s+/).join(' ')`) before BIP-39 validation and vault creation.
 */
import { useRef, useState } from 'react';
import { isBip39Word } from '@onezerowallet/crypto-vault';
import { t } from '../i18n';
import { Button, ErrorText, Notice, ScreenShell } from './common';

/** Split any whitespace run (newlines, tabs, double spaces) into lowercase words. */
function normalizeWords(text: string): string[] {
  return text
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((word) => word.length > 0);
}

export function ImportPhraseScreen({
  onBack,
  onNext,
  step,
}: {
  onBack: () => void;
  /** Receives the normalized words and the advanced flag; returns an error message or null. */
  onNext: (words: string[], forceTonNative: boolean) => Promise<string | null>;
  step?: { current: number; total: number };
}) {
  const phraseRef = useRef<HTMLTextAreaElement>(null);
  const [wordCount, setWordCount] = useState(0);
  const [invalidWords, setInvalidWords] = useState<string[]>([]);
  const [forceTonNative, setForceTonNative] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const readWords = (): string[] => normalizeWords(phraseRef.current?.value ?? '');

  const sync = (): void => {
    const words = readWords();
    setWordCount(words.length);
    setInvalidWords(words.filter((word) => !isBip39Word(word)));
    setError(null);
    setHint(null);
  };

  /** Clipboard Paste button: WebViews may deny readText(), so explain instead of failing silently. */
  const paste = async (): Promise<void> => {
    try {
      const text = await navigator.clipboard.readText();
      const words = normalizeWords(text);
      if (words.length === 0) {
        setHint(t('import.pasteEmpty'));
        return;
      }
      if (phraseRef.current) phraseRef.current.value = words.join(' ');
      sync();
    } catch {
      setHint(t('import.pasteBlocked'));
    }
  };

  const submit = async (): Promise<void> => {
    if (busy) return;
    const words = readWords();
    if (words.length !== 12 && words.length !== 24) {
      setError(t('import.wordCount'));
      return;
    }
    const bad = words.filter((word) => !isBip39Word(word));
    if (bad.length > 0) {
      setInvalidWords(bad);
      setError(t('import.invalidWord'));
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const failure = await onNext(words, forceTonNative);
      if (failure) setError(failure);
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScreenShell title={t('import.title')} onBack={onBack} step={step}>
      <div className="flex flex-col gap-1 px-1">
        <label htmlFor="import-phrase" className="text-[15px] font-bold text-ink">
          {t('import.subtitle')}
        </label>
        <p className="text-[12px] leading-relaxed text-ink-muted">{t('import.subtitleHint')}</p>
      </div>

      <div className="glass-panel p-3">
        <textarea
          id="import-phrase"
          data-testid="import-phrase"
          ref={phraseRef}
          rows={4}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          aria-describedby="import-phrase-hint"
          aria-invalid={invalidWords.length > 0}
          placeholder={t('import.placeholder')}
          onChange={sync}
          className={`glass-input w-full resize-none px-3.5 py-3 font-mono text-[14px] leading-relaxed text-ink placeholder:font-sans placeholder:text-[12.5px] placeholder:text-ink-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent-link)] ${
            invalidWords.length > 0 ? 'border-negative' : ''
          }`}
        />
        <div className="mt-2 flex items-center justify-between gap-2">
          <span
            data-testid="import-word-count"
            className="glass-pill rounded-full px-2.5 py-1 text-[11px] font-semibold"
            aria-live="polite"
          >
            {t('import.wordsBadge').replace('{count}', String(wordCount))}
          </span>
          <button
            type="button"
            onClick={() => {
              void paste();
            }}
            className="pressable glass-pill rounded-full px-3.5 py-1 text-[12px] font-semibold text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent-link)]"
          >
            {t('import.paste')}
          </button>
        </div>
      </div>

      <p id="import-phrase-hint" className="px-1 text-[11.5px] text-ink-muted">
        {invalidWords.length > 0
          ? `${t('import.invalidWord')}: ${invalidWords.slice(0, 3).join(', ')}`
          : t('import.phraseHelp')}
      </p>

      <details className="glass-panel px-4 py-3 text-[13px]">
        <summary className="cursor-pointer font-semibold text-ink-2">
          {t('import.advanced')}
        </summary>
        <label className="mt-2 flex items-start gap-2 text-ink">
          <input
            type="checkbox"
            checked={forceTonNative}
            onChange={(event) => {
              setForceTonNative(event.target.checked);
            }}
            className="mt-0.5 h-4 w-4 accent-[color:var(--accent-primary)]"
          />
          <span>{t('import.forceTon')}</span>
        </label>
      </details>

      {hint ? (
        <p role="status" aria-live="polite" className="px-1 text-[12.5px] text-ink-2">
          {hint}
        </p>
      ) : null}
      {error ? <ErrorText>{error}</ErrorText> : null}
      <Notice tone="warning">{t('welcome.never.ask')}</Notice>
      <Button
        onClick={() => {
          void submit();
        }}
        disabled={busy}
      >
        {busy ? t('common.working') : t('import.continue')}
      </Button>
    </ScreenShell>
  );
}

export function DisambiguateScreen({
  onBack,
  onChoose,
  step,
}: {
  onBack: () => void;
  onChoose: (accountType: 'bip39-multichain' | 'ton-native-only') => void;
  step?: { current: number; total: number };
}) {
  return (
    <ScreenShell title={t('import.disambiguate.title')} onBack={onBack} step={step}>
      <p className="px-1 text-[13px] leading-relaxed text-ink-2">{t('import.disambiguate.body')}</p>
      <Button
        onClick={() => {
          onChoose('bip39-multichain');
        }}
      >
        {t('import.disambiguate.standard')}
      </Button>
      <Button
        variant="secondary"
        onClick={() => {
          onChoose('ton-native-only');
        }}
      >
        {t('import.disambiguate.ton')}
      </Button>
    </ScreenShell>
  );
}
