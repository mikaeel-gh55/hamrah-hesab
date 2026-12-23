import express from 'express';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { authRouter } from './src/server/routes/authRoutes.ts';
import { entityRouter } from './src/server/routes/entityRoutes.ts';
import { checkRouter } from './src/server/routes/checkRoutes.ts';
import { ledgerRouter } from './src/server/routes/ledgerRoutes.ts';
import { investorPortalRouter } from './src/server/routes/investorPortalRoutes.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '10mb' }));

  // Health check (no eager DB connection probe per Cloud SQL best practices)
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'hamrah-hesab' });
  });

  // Mount API routes
  app.use('/api/auth', authRouter);
  app.use('/api/investor-portal', investorPortalRouter);
  app.use('/api', entityRouter);
  app.use('/api', checkRouter);
  app.use('/api', ledgerRouter);

  // Unknown API route returns JSON 404
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'مسیر API یافت نشد.' });
  });

  const isProduction = process.env['NODE_ENV'] === 'production';

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env['PORT'] || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`Hamrah Hesab server running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
