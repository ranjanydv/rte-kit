import Image from 'next/image';
import { canOptimizeImage } from '../lib/image-hosts.js';

// Mirrors Bullhouse's SafeNextImage: only a source the optimizer is configured for goes through next/image.
export function SafeImage({ src, alt, title, width, height, loading, decoding }) {
  if (canOptimizeImage(src) && width && height) {
    return <Image src={src} alt={alt} title={title} width={width} height={height} loading={loading} decoding={decoding} />;
  }
  return <img src={src} alt={alt} title={title} width={width} height={height} loading={loading} decoding={decoding} />;
}
