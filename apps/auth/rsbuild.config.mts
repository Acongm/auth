import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { defineConfig } from '@rsbuild/core';
import { pluginReact } from '@rsbuild/plugin-react';
import { pluginModuleFederation } from '@module-federation/rsbuild-plugin';
import tailwind from '@tailwindcss/postcss';
import postcss from 'postcss';

export default defineConfig(async () => {
  const from = resolve('app/globals.css');
  // 联邦挂载点继承 Shell 的 ui-theme，避免重复声明浅色变量覆盖深色主题。
  const input = postcss.parse(await readFile(from, 'utf8'), { from });
  input.walkAtRules('import', (rule) => {
    if (rule.params.includes('@acongm-peng/ui-theme/tokens.css')) rule.remove();
  });
  const { root } = await postcss([tailwind({ optimize: false })]).process(input, { from });
  // 只约束联邦产物。保留嵌套规则、关键帧与 Tailwind 层级，独立站沿用原入口。
  root.walkRules((rule) => {
    if (rule.parent?.type === 'rule' ||
        (rule.parent?.type === 'atrule' && rule.parent.name.endsWith('keyframes'))) return;
    rule.selectors = rule.selectors.map((selector) => {
      if (selector === '[data-ac-account]') return selector;
      if (/^(?:html|body|:root|:host)\b/.test(selector)) {
        return selector.replace(/^(?:html|body|:root|:host)\b/, '[data-ac-account]');
      }
      return ':where([data-ac-account]) ' + selector;
    });
  });
  const css = root.toString();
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
