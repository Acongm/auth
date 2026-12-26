import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { defineConfig } from '@rsbuild/core';
import { pluginReact } from '@rsbuild/plugin-react';
import { pluginModuleFederation } from '@module-federation/rsbuild-plugin';
import tailwind from '@tailwindcss/postcss';
import postcss from 'postcss';

export default defineConfig(async () => {
  const from = resolve('app/globals.css');
  const { css } = await postcss([tailwind()]).process(await readFile(from, 'utf8'), { from });
  return {
    server: { publicDir: false, cors: { origin: ["https://acongm.com", "https://doc.acongm.com"] } },
    plugins: [pluginReact(), pluginModuleFederation({
      name: 'account',
      filename: 'remote.js',
      manifest: true,
      exposes: { './Module': './remote/Module.tsx' },
      shared: {},
      dts: false,
    })],
    output: { distPath: { root: 'public/mf' }, assetPrefix: 'auto' },
    tools: { htmlPlugin: false },
    source: {
      entry: {},
      define: {
        __ACCOUNT_STYLES__: JSON.stringify(css),
        'process.env.NEXT_PUBLIC_SUPABASE_URL': 'undefined',
        'process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY': 'undefined',
        'process.env.NEXT_PUBLIC_AUTH_URL': JSON.stringify(process.env.NEXT_PUBLIC_AUTH_URL ?? 'https://auth.acongm.com'),
        'process.env.SITE_DOMAIN_AUTH': 'undefined',
        'process.env.NEXT_PUBLIC_AUTH_LOCAL': JSON.stringify(process.env.NEXT_PUBLIC_AUTH_LOCAL ?? ''),
        'process.env.NEXT_PUBLIC_AUTH_COOKIE_DOMAIN': 'undefined',
      },
    },
    resolve: {
      alias: {
        '@': resolve('.'),
        'react': resolve('node_modules/react'),
        'react-dom': resolve('node_modules/react-dom'),
      },
    },
  };
});
