// Test setup — mock Telegram environment and DOM matchers
import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { afterEach } from 'vitest';
import { mockTelegramEnvironment } from '../telegram/__mocks__/telegramMock';

// Flows run real Argon2id; under a parallel CI run the default 1s async-query window is too
// tight. Assertions are unchanged — only the wait window grows.
configure({ asyncUtilTimeout: 5000 });

mockTelegramEnvironment();

afterEach(() => {
  cleanup();
});
