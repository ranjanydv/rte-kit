import { optimizableImageSources } from './lib/image-hosts.js';

const sources = optimizableImageSources();
if (!sources.length) throw new Error('FIXTURE_IMG_PORT is required: the allowed image host is a local server');

export default {
  images: {
    // The allowed host is the script's local static server, which Next refuses to fetch from by default.
    dangerouslyAllowLocalIP: true,
    remotePatterns: sources.map(({ protocol, hostname, port, pathnamePrefix }) => ({
      protocol,
      hostname,
      port,
      pathname: `${pathnamePrefix}/**`,
      search: '',
    })),
  },
};
