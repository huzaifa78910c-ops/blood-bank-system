import '@testing-library/jest-dom/vitest';
import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';

// Unmount rendered components after each test so tests do not see each other's DOM.
afterEach(() => cleanup());
