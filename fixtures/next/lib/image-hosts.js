// The only remote images the Next optimizer may fetch. next.config reads this list for remotePatterns and
// canOptimizeImage mirrors it (Bullhouse lib/image-hosts.ts). The one host is the script's local server.
export function optimizableImageSources() {
  const port = process.env.FIXTURE_IMG_PORT;
  return port ? [{ protocol: 'http', hostname: '127.0.0.1', port, pathnamePrefix: '/img' }] : [];
}

export function canOptimizeImage(src) {
  if (!src) return false;
  if (src.startsWith('/') && !src.startsWith('//')) return true;
  let url;
  try {
    url = new URL(src);
  } catch {
    return false;
  }
  if (url.search) return false;
  return optimizableImageSources().some(
    (s) => url.protocol === `${s.protocol}:` && url.hostname === s.hostname && url.port === s.port && url.pathname.startsWith(`${s.pathnamePrefix}/`),
  );
}
