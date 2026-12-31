import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { DEV_CHAT_SYSTEM_INSTRUCTION } from './vite.devChatPrompt.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function loadRootEnv() {
  const envPath = path.resolve(__dirname, '../.env');
  const vars = {};
  if (!fs.existsSync(envPath)) return vars;
  const content = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    const val = line.slice(eqIndex + 1).trim().replace(/^['"]|['"]$/g, '');
    vars[key] = val;
  }
  return vars;
}

function devGeminiChatPlugin() {
  return {
    name: 'dev-gemini-chat-proxy',
    apply: 'serve',
    configureServer(server) {
      const booksPath = path.resolve(__dirname, 'src/mockPCBooks.json');
      let mockBooks = [];
      try {
        mockBooks = JSON.parse(fs.readFileSync(booksPath, 'utf8'));
      } catch {
        mockBooks = [];
      }

      server.middlewares.use('/__dev-ai/chat', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end(JSON.stringify({ message: 'Method Not Allowed' }));
          return;
        }

        let bodyRaw = '';
        req.on('data', (chunk) => {
          bodyRaw += chunk;
          if (bodyRaw.length > 64 * 1024) {
            req.destroy();
          }
        });
        req.on('end', async () => {
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          try {
            const envVars = loadRootEnv();
            const apiKey = process.env.GEMINI_API_KEY || envVars.GEMINI_API_KEY || '';
            const model = process.env.GEMINI_MODEL || envVars.GEMINI_MODEL || 'gemini-3.5-flash-lite';
            if (!apiKey) {
              res.statusCode = 503;
              res.end(JSON.stringify({ message: 'Chưa cấu hình GEMINI_API_KEY trong file .env gốc.' }));
              return;
            }

            const payload = JSON.parse(bodyRaw || '{}');
            const message = String(payload.message || '').trim();
            if (!message) {
              res.statusCode = 400;
              res.end(JSON.stringify({ message: 'Tin nhắn không được để trống.' }));
              return;
            }

            const bookIds = Array.isArray(payload.bookIds) ? payload.bookIds : [];
            const matchedBooks = bookIds
              .map((id) => mockBooks.find((b) => String(b.id) === String(id)))
              .filter(Boolean)
              .slice(0, 4);

            const catalogText = matchedBooks.length
              ? matchedBooks
                  .map(
                    (b) =>
                      `- [ID ${b.id} | Mã ${b.code || 'chưa rõ'}] "${b.title}" | Tác giả: ${b.author || 'chưa rõ'} | Ngành: ${b.category || 'chưa rõ'} | Loại: ${b.type || 'chưa rõ'} | Kệ: ${b.location || 'chưa rõ'} | Còn: ${b.availableQuantity ?? 0}/${b.quantity ?? 0}`
                  )
                  .join('\n')
              : 'Không có sách nào được xác minh cho truy vấn này.';

            const contents = [];
            const appendTurn = (role, text) => {
              const last = contents[contents.length - 1];
              if (last && last.role === role) {
                last.parts[0].text += `\n${text}`;
                return;
              }
              contents.push({ role, parts: [{ text }] });
            };

            const rawHistory = Array.isArray(payload.history) ? payload.history.slice(-8) : [];
            const firstUserIdx = rawHistory.findIndex((t) => t?.role === 'user');
            if (firstUserIdx >= 0) {
              for (const turn of rawHistory.slice(firstUserIdx)) {
                if (!turn?.text?.trim()) continue;
                if (turn.role !== 'user' && turn.role !== 'model') continue;
                appendTurn(turn.role, turn.text.trim());
              }
            }
            if (contents.length && contents[contents.length - 1].role === 'user') {
              contents.pop();
            }
            appendTurn('user', message);

            const geminiRes = await fetch(
              `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
              {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'x-goog-api-key': apiKey,
                },
                body: JSON.stringify({
                  system_instruction: {
                    parts: [{ text: `${DEV_CHAT_SYSTEM_INSTRUCTION}\n\nDANH MỤC ĐÃ XÁC MINH:\n${catalogText}` }],
                  },
                  contents,
                  generationConfig: {
                    temperature: 0.7,
                    topP: 0.9,
                    maxOutputTokens: 768,
                  },
                }),
              }
            );

            if (!geminiRes.ok) {
              res.statusCode = 502;
              res.end(JSON.stringify({ message: `Gemini API lỗi HTTP ${geminiRes.status}` }));
              return;
            }

            const data = await geminiRes.json();
            const parts = data?.candidates?.[0]?.content?.parts || [];
            const text = parts
              .filter((p) => !p?.thought && typeof p?.text === 'string')
              .map((p) => p.text)
              .join('')
              .trim();

            if (!text) {
              res.statusCode = 502;
              res.end(JSON.stringify({ message: 'AI không trả về nội dung.' }));
              return;
            }

            res.statusCode = 200;
            res.end(
              JSON.stringify({
                requestId: crypto.randomUUID(),
                text,
                matchedBooks,
                source: 'ai',
                intent: matchedBooks.length ? 'book_search' : 'library_question',
                generatedAt: new Date().toISOString(),
              })
            );
          } catch (err) {
            res.statusCode = 500;
            res.end(JSON.stringify({ message: err?.message || 'Dev AI middleware error' }));
          }
        });
      });
    },
  };
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), devGeminiChatPlugin()],
  server: {
    port: 5173,
    host: true,
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: './src/test/setup.js',
  },
  build: {
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('react') || id.includes('react-dom') || id.includes('react-router-dom')) {
            return 'vendor-react';
          }
          if (id.includes('lucide-react')) {
            return 'vendor-icons';
          }
          if (id.includes('axios')) {
            return 'vendor-utils';
          }
        },
      },
    },
  },
});
