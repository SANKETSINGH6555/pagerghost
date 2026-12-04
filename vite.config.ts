/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: true,
    passWithNoTests: true,
    setupFiles: ['./src/tests/setup.ts'],
    include: ['tests/**/*.spec.{ts,tsx}', 'src/tests/**/*.{test,spec}.{ts,tsx}'],
  },
});
