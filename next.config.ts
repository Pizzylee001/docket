import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  transpilePackages: [
    "@qorechain/qoreseal",
    "@qorechain/pqc",
    "@qorechain/qoresign",
    "@qorechain/evm",
    "@qorechain/sdk",
    "@qorechain/qorex-types",
  ],
};

export default nextConfig;
