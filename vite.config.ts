import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import { BASENAME } from './src/app/routing.ts'

/**
 * HTTPS é opcional e só é ativado quando `MURAL_HTTPS=1`.
 * O modo padrão (`npm run dev`) continua em HTTP, sem depender de certificados.
 */
const useHttps = process.env.MURAL_HTTPS === '1'

const HTTPS_KEY_PATH = new URL('./.cert/lan-key.pem', import.meta.url)
const HTTPS_CERT_PATH = new URL('./.cert/lan-cert.pem', import.meta.url)

function readHttpsConfig() {
  try {
    return {
      key: readFileSync(HTTPS_KEY_PATH),
      cert: readFileSync(HTTPS_CERT_PATH),
    }
  } catch {
    throw new Error(
      'MURAL_HTTPS=1 exige os certificados locais em .cert/lan-key.pem e ' +
        '.cert/lan-cert.pem. Gere-os com:\n\n' +
        '  mkcert -key-file .cert/lan-key.pem -cert-file .cert/lan-cert.pem ' +
        '192.168.0.66 localhost 127.0.0.1\n\n' +
        'Esses arquivos são locais e não devem ser versionados.',
    )
  }
}

// https://vite.dev/config/
export default defineConfig({
  // Raiz do domínio (ver `BASENAME`).
  base: `${BASENAME}/`,
  plugins: [react()],
  server: {
    // Porta própria: o Ninho usa a 5173 e navegador isola dados por origem.
    port: 5180,
    strictPort: true,
    // Endereços IP da rede local já são aceitos pelo Vite por padrão.
    ...(useHttps ? { https: readHttpsConfig() } : {}),
  },
  optimizeDeps: {
    // O SDK contém workers e arquivos WASM; não deve ser pré-otimizado pelo Vite.
    exclude: ['@powersync/web'],
  },
  worker: {
    format: 'es',
  },
  build: {
    rollupOptions: {
      input: {
        // O aplicativo principal continua sendo a entrada padrão.
        mural: fileURLToPath(new URL('./index.html', import.meta.url)),
        // A página da prova técnica de revogação fica só no servidor de
        // desenvolvimento; não entra no build publicado.
      },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    restoreMocks: true,
  },
})
