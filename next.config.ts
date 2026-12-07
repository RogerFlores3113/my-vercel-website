import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The resume prints rogerflores.dev/experiments; the writeups live on their own subdomain.
  async redirects() {
    return [
      { source: "/experiments", destination: "https://experiments.rogerflores.dev", permanent: false },
    ];
  },
};

export default nextConfig;
