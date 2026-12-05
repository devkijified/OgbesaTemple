/** @type {import('next').NextConfig} */
const nextConfig = {
  // Media uploads (voice notes, gallery photos and videos, workspace
  // photos) travel as base64 through the /api/actions route. Next's
  // server actions limit does not apply to route handlers, but keep the
  // experimental body size generous for parity with the app's own limits.
  experimental: {
    serverActions: { bodySizeLimit: "20mb" },
  },
};

export default nextConfig;
