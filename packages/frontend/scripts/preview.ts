import { join } from 'node:path';

const root = join(import.meta.dir, '..');
const outdir = join(root, 'dist');
const port = Number(process.env.PORT ?? 4321);

Bun.serve({
  port,
  async fetch(request) {
    const url = new URL(request.url);
    const pathname = decodeURIComponent(url.pathname);
    const candidate = join(outdir, pathname === '/' ? 'index.html' : pathname);
    if (candidate.startsWith(outdir)) {
      const file = Bun.file(candidate);
      if (await file.exists()) {
        return new Response(file);
      }
    }

    if (!pathname.includes('.')) {
      const index = Bun.file(join(outdir, 'index.html'));
      if (await index.exists()) {
        return new Response(index, { headers: { 'Content-Type': 'text/html' } });
      }
    }

    return new Response('Not found', { status: 404 });
  },
});

console.log(`[frontend] preview listening on http://localhost:${port}`);
