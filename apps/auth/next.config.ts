import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  allowedDevOrigins: ["127.0.0.1"],
  transpilePackages: ["@acongm-peng/auth-client", "@acongm-peng/config"],
  experimental: {
    externalDir: true,
  },
};

export default nextConfig;
