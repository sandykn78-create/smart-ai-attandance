import 'dotenv/config';
import express from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { authRouter } from './src/server/routes-auth.ts';
import { adminRouter } from './src/server/routes-admin.ts';
import { teacherRouter } from './src/server/routes-teacher.ts';
import { studentRouter } from './src/server/routes-student.ts';
import { ensureStorageDirs } from './src/lib/storage.ts';

async function startServer() {
  ensureStorageDirs();

  const app = express();
  const configuredProxyHops = Number(process.env.TRUST_PROXY_HOPS || 0);
  app.set(
    'trust proxy',
    Number.isInteger(configuredProxyHops) && configuredProxyHops > 0
      ? configuredProxyHops
      : false
  );
  app.use(express.json({ limit: '4mb' }));
  app.use(express.urlencoded({ extended: true }));

  // Mount API routes
  app.use('/api', authRouter);
  app.use('/api', adminRouter);
  app.use('/api', teacherRouter);
  app.use('/api', studentRouter);
  app.use('/api', (_req, res) => {
    return res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Global error handler returning sanitized messages
  app.use(
    (
      err: Error,
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      console.error('Unhandled server error:', err);
      if (err.message?.includes('File too large')) {
        return res.status(413).json({ error: 'Uploaded file exceeds the 10 MB limit.' });
      }
      if (err.name === 'MulterError') {
        return res.status(400).json({ error: 'Invalid file upload payload.' });
      }
      return res.status(500).json({ error: 'An unexpected server error occurred.' });
    }
  );

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const PORT = 3000;
  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`AI Smart Attendance server listening on http://localhost:${PORT}`);
  });
  server.keepAliveTimeout = 65000;
  server.headersTimeout = 66000;
  server.requestTimeout = 90000;
}

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled promise rejection:', reason);
});

startServer().catch((err) => {
  console.error('Fatal server startup failure:', err);
  process.exit(1);
});
