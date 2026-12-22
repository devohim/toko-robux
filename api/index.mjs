// Single Vercel function serving both the gateway and the admin panel.
import { Readable } from 'node:stream';

const env = process.env;

const dbUrl = env.DATABASE_URL || '';
const missing = [];
if (!/^(libsql|https):\/\//.test(dbUrl)) missing.push('DATABASE_URL (libsql://... from Turso)');
if (!env.GOPAY_MASTER_KEY) missing.push('GOPAY_MASTER_KEY');

const publicHost = env.VERCEL_PROJECT_PRODUCTION_URL || env.VERCEL_URL;
// These must be set before the apps are imported.
env.LOG_DIR ||= '/tmp/logs';
env.PUBLIC_GATEWAY_URL ||= publicHost ? `https://${publicHost}` : 'http://localhost:3000';
env.PROTOCOL_HEADER ||= 'x-forwarded-proto';
env.HOST_HEADER ||= 'x-forwarded-host';
env.ADDRESS_HEADER ||= 'x-real-ip';

let ready;

// Vercel may consume the request stream before this function runs, which SvelteKit cannot read.
// Hand it a fresh stream with the same bytes instead.
async function replayRequest(req) {
  const chunks = [];
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    let size = 0;
    await new Promise((resolve, reject) => {
      req.on('data', (chunk) => {
        size += chunk.length;
        if (size <= 512 * 1024) chunks.push(Buffer.from(chunk));
      });
      req.on('end', () => (size <= 512 * 1024 ? resolve() : reject(new Error('Request body too large'))));
      req.on('error', reject);
    });
  }
  const copy = new Readable({ read() {} });
  for (const key of ['method', 'url', 'headers', 'rawHeaders', 'httpVersion', 'httpVersionMajor', 'socket']) {
    copy[key] = req[key];
  }
  if (chunks.length) copy.push(Buffer.concat(chunks));
  copy.push(null);
  return copy;
}

async function boot() {
  const load = async (module) => (await module).default ?? (await module);
  const { app } = await load(import('../apps/gateway/dist/app.js'));
  const { createInternalApp } = await load(import('../apps/gateway/dist/internalApp.js'));
  const { initDatabase } = await load(import('../apps/gateway/dist/utils/db.js'));

  app.set('trust proxy', 1);
  await initDatabase();

  // The private admin API listens on loopback only, so it is never reachable from the internet.
  const server = await new Promise((resolve, reject) => {
    const s = createInternalApp().listen(0, '127.0.0.1', () => resolve(s));
    s.on('error', reject);
  });
  server.unref();
  env.GATEWAY_INTERNAL_URL = `http://127.0.0.1:${server.address().port}`;

  const { handler: admin } = await import('../apps/admin/build/handler.js');
  return { app, admin };
}

export default async function handler(req, res) {
  if (missing.length) {
    res.statusCode = 500;
    res.end(`Missing Vercel environment variables: ${missing.join(', ')}`);
    return;
  }

  try {
    ready ||= boot();
    const { app, admin } = await ready;
    const { pathname } = new URL(req.url, 'http://localhost');
    if (pathname === '/' || /^\/(admin|_app)(\/|$)/.test(pathname)) {
      if (pathname === '/') {
        res.writeHead(307, { Location: '/admin' });
        res.end();
        return;
      }
      admin(await replayRequest(req), res, () => app(req, res));
      return;
    }
    app(req, res);
  } catch (error) {
    ready = undefined;
    console.error('[Vercel] Startup failed:', error);
    res.statusCode = 500;
    res.end('Server failed to start. Check the Vercel function logs.');
  }
}
