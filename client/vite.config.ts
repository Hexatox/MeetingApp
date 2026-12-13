import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import react from '@vitejs/plugin-react';
import { loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const certPath = path.resolve(process.cwd(), env.HTTPS_CERT_FILE || '../localhost+2.pem');
  const keyPath = path.resolve(process.cwd(), env.HTTPS_KEY_FILE || '../localhost+2-key.pem');
  const useHttps = env.HTTPS !== 'false' && fs.existsSync(certPath) && fs.existsSync(keyPath);
  const httpsOptions = useHttps
    ? { cert: fs.readFileSync(certPath), key: fs.readFileSync(keyPath) }
    : undefined;

  return {
  plugins: [react()],
  server: {
    port: 5173,
    host: true,
    allowedHosts: true,
    https: httpsOptions,
    proxy: {
      '/api': {
        target: `${useHttps ? 'https' : 'http'}://localhost:3001`,
        secure: false,
        changeOrigin: true,
      },
      '/socket.io': {
        target: `${useHttps ? 'https' : 'http'}://localhost:3001`,
        secure: false,
        ws: true,
        changeOrigin: true,
      },
    },
  },
  };
});
