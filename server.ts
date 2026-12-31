import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { createAIProvider } from './server/ai/index.ts';
import { registerNotifyRoutes } from './server/notify/routes.ts';
import { registerCommissionRoutes } from './server/commissions/routes.ts';
import { registerAuthRoutes } from './server/auth/routes.ts';
import { registerRiskRoutes } from './server/risk/routes.ts';
import { registerAgentRoutes } from './server/ai/agentRoutes.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

// All LLM access goes through this provider so the vendor can be swapped.
const ai = createAIProvider();

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.use('/api/agent/transcribe-note', express.json({ limit: '8mb' }));
  app.use(express.json({ limit: '512kb' }));
  registerNotifyRoutes(app);
  registerCommissionRoutes(app);
  registerAuthRoutes(app);
  registerRiskRoutes(app, ai);

  registerAgentRoutes(app, ai);

  const distCandidates = [
    path.resolve(__dirname, 'dist'),
    path.resolve(__dirname, '..', 'dist'),
    path.resolve(process.cwd(), 'dist'),
  ];
  const distPath =
    distCandidates.find((dir) => fs.existsSync(path.join(dir, 'index.html'))) ??
    path.resolve(process.cwd(), 'dist');
  const distIndexPath = path.join(distPath, 'index.html');
  const isDevMode =
    process.env.NODE_ENV === 'development' ||
    (process.env.NODE_ENV !== 'production' && !fs.existsSync(distIndexPath));

  if (isDevMode) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: false,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    // Digital Asset Links for the Android app (com.etamman.app). express.static
    // skips dot-folders by default, so serve /.well-known explicitly.
    app.use('/.well-known', express.static(path.join(distPath, '.well-known')));
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      if (!fs.existsSync(distIndexPath)) {
        return res.status(503).send('Application bundle is not built.');
      }
      return res.sendFile(distIndexPath);
    });
  }

  httpServer.on('error', (err) => {
    console.error('[server] HTTP server error:', err);
    process.exit(1);
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Etamman server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('[server] Failed to start server:', err);
  process.exit(1);
});
