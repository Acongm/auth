# auth

OAuth 中枢（**auth.acongm.com**）及共享包 `packages/auth-client`、`packages/config`。

采用业界常见的 **独立 auth 子域 SSO 中转** 模式：集中处理 GitHub OAuth，通过 `Domain=.acongm.com` 的 Supabase Session Cookie 在 portal / chat / API 间共享登录态。

## 快速开始

```bash
pnpm install
cp apps/auth/.env.example apps/auth/.env.local
pnpm dev
```

本地访问：http://localhost:3100/login

## 目录结构

```
apps/auth              # Next.js SSO 中转应用
packages/auth-client   # 浏览器/服务端 Supabase 客户端 + hooks
packages/config        # site.config.yaml 加载器
site.config.yaml       # 平台域名、限额、OAuth 配置
docs/oauth-setup.md    # Supabase / Vercel / 域名配置
```

## Issues

- Epic：[Platform v2 — auth](https://github.com/Acongm/auth/issues/16)
- 迁移记录：[docs/issues-migration.md](./docs/issues-migration.md)

## 部署

API 就绪后见 [docs/deploy-checklist.md](./docs/deploy-checklist.md)。

Root Directory 设为 `apps/auth`，详见 [docs/oauth-setup.md](./docs/oauth-setup.md)。

### Shell 账号页

Shell 确认用户已登录后，加载 `https://auth.acongm.com/account` 或 `/account#settings`。Auth 使用 `@acongm-peng/platform-header/bridge` 的 `useShellFrame` 校验父窗口。只有握手时收到 `header: 'host'` 才隐藏本站页头。资料和偏好仍由 Auth 通过 `auth-client` 请求和保存。

访客、会话失效或账号不匹配时，子页撤下编辑器，向已握手的父站发出 `{ type: 'acongm:session-changed', app: 'account' }`。宿主重新读取会话。登录、OAuth 回调和退出均在顶层完成。普通网络错误和 403 保留原有错误展示。

先部署 Auth，再启用 Shell 账号入口。核对 `/account` 响应只允许 `https://acongm.com` 和 `https://doc.acongm.com` 作为祖先页面，且没有额外的 `X-Frame-Options: DENY`。其他页面继续禁止嵌入。回退时先将宿主入口切回顶层链接，再回退 Auth。

本地使用 `NEXT_PUBLIC_AUTH_LOCAL=1`、`NEXT_PUBLIC_AUTH_URL=http://127.0.0.1:3100` 运行 `pnpm dev`，Shell 对应同名主机的 8127 和 8128 端口。执行 `pnpm test:e2e e2e/account-frame.spec.ts` 验证跨源嵌入、顶层登录、锚点和失效处理。默认模拟宿主与账号服务。

## 子应用接入

```ts
import { getOAuthLoginUrl } from "@acongm/config";
import { createBrowserClient, useSession } from "@acongm/auth-client";
```
