import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  transpilePackages: ['@lateron/shared'],
  poweredByHeader: false,
};

export default nextConfig;
