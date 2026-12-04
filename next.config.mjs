/** @type {import('next').NextConfig} */
const nextConfig = {
  // Header di sicurezza di base: niente iframe esterni, niente sniffing, referrer minimo.
  async headers() {
    return [{
      source: '/(.*)',
      headers: [
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        { key: 'Permissions-Policy', value: 'microphone=(self), camera=(), geolocation=()' },
      ],
    }];
  },
};
export default nextConfig;
