import './env.ts';
import { Hono } from 'hono';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { readFileSync, existsSync } from 'node:fs';
import { relative } from 'node:path';
import { api } from './app.ts';
import { UPLOAD_DIR } from './db.ts';

const app = new Hono();

app.route('/api', api);

// Menu photos.
app.use('/uploads/*', serveStatic({ root: relative(process.cwd(), UPLOAD_DIR) || '.', rewriteRequestPath: (p) => p.replace(/^\/uploads/, '') }));

// The built web pages (npm run build). In development Vite serves them instead.
if (existsSync('dist/index.html')) {
  app.use('/*', serveStatic({ root: 'dist' }));
  // Any other page path is handled by the app in the browser. Read fresh so a rebuild is picked up.
  app.get('*', (c) => (c.req.path.startsWith('/api/') ? c.notFound() : c.html(readFileSync('dist/index.html', 'utf8'))));
}

// On a real server the staff PIN must be set, or anyone could open the kitchen and admin pages with 1234.
if (process.env.NODE_ENV === 'production' && (!process.env.STAFF_PIN || process.env.STAFF_PIN === '1234')) {
  console.error('Set STAFF_PIN (not 1234) before running in production.');
  process.exit(1);
}

const port = Number(process.env.PORT ?? 3000);
serve({ fetch: app.fetch, port }, () => {
  console.log(`Food order server on http://localhost:${port}`);
  if (!process.env.STAFF_PIN) console.warn('STAFF_PIN is not set: the kitchen PIN is 1234. Set it in .env.');
});
