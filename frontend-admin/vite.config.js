import os from 'node:os'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import basicSsl from '@vitejs/plugin-basic-ssl'

function detectLanIp() {
  const interfaces = os.networkInterfaces()
  const candidates = []

  for (const [name, addrs] of Object.entries(interfaces)) {
    if (/radmin|vpn|wsl|vethernet|vmware|virtualbox|loopback/i.test(name)) continue
    for (const addr of addrs || []) {
      if (addr.family === 'IPv4' && !addr.internal) {
        candidates.push(addr.address)
      }
    }
  }

  return (
    candidates.find((ip) => ip.startsWith('192.168.')) ||
    candidates.find((ip) => ip.startsWith('10.')) ||
    candidates[0] ||
    ''
  )
}

const isVitest = Boolean(process.env.VITEST)

export default defineConfig({
  plugins: isVitest ? [react()] : [react(), basicSsl()],
  define: {
    __LAN_HOST__: JSON.stringify(detectLanIp()),
  },
  server: {
    port: 5174,
    host: true,
    allowedHosts: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8080',
        changeOrigin: true,
        configure: (proxy) => {
          proxy.on('proxyReq', (proxyReq) => {
            proxyReq.removeHeader('origin')
          })
        },
      },
      '/ws': {
        target: 'http://127.0.0.1:8080',
        changeOrigin: true,
        ws: true,
      },
      '/ws-raw': {
        target: 'http://127.0.0.1:8080',
        changeOrigin: true,
        ws: true,
      },
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: './src/test/setup.js',
  },
})
