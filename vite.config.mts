import { defineConfig } from 'vite'

const port = Number(process.env.PORT ?? 5174)
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Porta de desenvolvimento inválida.')

export default defineConfig({
  base: './',
  server: { host: '127.0.0.1', port, strictPort: true },
  plugins: [{
    name: 'sapodesk-dev-csp',
    apply: 'serve',
    transformIndexHtml: html => html.replace("connect-src 'self' chan-media:", `connect-src 'self' chan-media: ws://127.0.0.1:${port}`),
  }],
})
