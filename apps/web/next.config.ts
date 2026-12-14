import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: [
    '@aiem/ui',
    '@aiem/types',
    '@aiem/validation',
    '@aiem/analytics',
  ],
};

export default nextConfig;
