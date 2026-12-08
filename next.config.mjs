const headers = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "Content-Security-Policy", value: "default-src 'self'; img-src 'self' data: blob: https://tile.openstreetmap.org https://*.tile.openstreetmap.org https://*.basemaps.cartocdn.com; style-src 'self' 'unsafe-inline' https://unpkg.com; script-src 'self' 'unsafe-inline' 'unsafe-eval'; connect-src 'self'; font-src 'self' data:; frame-ancestors 'none'; base-uri 'self'; form-action 'self' https://accounts.google.com" }
];
export default { outputFileTracingIncludes: { "/api/**/*": ["node_modules/header-generator/data_files/**/*"] }, serverExternalPackages: ["@sparticuz/chromium-min", "puppeteer-core", "@crawlee/cheerio", "@apify/log", "@crawlee/http", "@crawlee/basic", "@crawlee/core"], poweredByHeader: false, async headers() { return [{ source: "/(.*)", headers }]; } };
