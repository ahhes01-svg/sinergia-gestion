import { defineConfig } from 'astro/config';
import node from '@astrojs/node';
import vercel from '@astrojs/vercel';

// En Vercel se usa su adaptador; en cualquier otro servidor, Node standalone.
const enVercel = !!process.env.VERCEL;

export default defineConfig({
  output: 'server',
  adapter: enVercel ? vercel() : node({ mode: 'standalone' }),
  security: { checkOrigin: true },
  server: { host: true, port: 4321 },
});
