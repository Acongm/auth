import type { NextConfig } from "next";

/**
 * __CUSTOM__TAG__
 * @purpose 只允许指定的两个 Shell 站点加载账号维护页。
 * @reason 登录、回调和退出必须在顶层打开，本地端口只对开发服务器开放。
 */
const accountParents = ["https://acongm.com", "https://doc.acongm.com"];
if (process.env.NODE_ENV === "development" && process.env.NEXT_PUBLIC_AUTH_LOCAL === "1") {
  accountParents.push(
    "http://127.0.0.1:8127", "http://127.0.0.1:8128",
    "http://localhost:8127", "http://localhost:8128",
  );
}

const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        source: "/mf/:path*",
        headers: [
          { key: "Access-Control-Allow-Origin", value: "*" },
          { key: "Cache-Control", value: "public, max-age=0, must-revalidate" },
        ],
      },
      {
        source: "/((?!account$).*)",
        headers: [
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "X-Frame-Options", value: "DENY" },
        ],
      },
      {
        source: "/account",
        headers: [
          { key: "Content-Security-Policy", value: "frame-ancestors " + accountParents.join(" ") },
        ],
      },
    ];
  },
  allowedDevOrigins: ["127.0.0.1"],
  transpilePackages: ["@acongm-peng/auth-client", "@acongm-peng/config"],
  experimental: {
    externalDir: true,
  },
};

export default nextConfig;
