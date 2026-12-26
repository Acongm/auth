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

Shell 验证登录后，从 `https://auth.acongm.com/mf/mf-manifest.json` 加载 `account/Module`。独立入口 `https://auth.acongm.com/account` 自行渲染页头，两个入口共用资料和偏好表单。登录、OAuth 回调和退出均在顶层完成。所有 Auth 页面禁止被嵌入，只有公开的联邦静态资源提供跨域读取。

宿主通过共享的 `platform-header/remote` 传递公开路径和请求前缀。资料请求由 `auth-client` 发往 `/api/account/user/*`，独立站使用 `/api/user/*`。保存资料或会话失效时，模块调用无参数的 `refreshSession()`，宿主重新读取会话。403 和网络错误保留草稿。离开账号页后会卸载私有表单。

运行 `pnpm test:e2e e2e/account-federation.spec.ts`，测试会生成联邦资源，并以两个不同端口的宿主加载真实模块，检查锚点、主题、登录返回地址、保存和会话失效。默认模拟账号服务，CI 另用隔离 Supabase 校验持久化。回退使用仍提供同一模块契约的 Auth 发布版本。

## 子应用接入

```ts
import { getOAuthLoginUrl } from "@acongm/config";
import { createBrowserClient, useSession } from "@acongm/auth-client";
```
