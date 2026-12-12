import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// BASE_PATH lets you deploy under https://<user>.github.io/<repo>/ ; defaults to "/" for a custom domain.
export default defineConfig({
  plugins: [react()],
  base: process.env.BASE_PATH ?? '/',
});
