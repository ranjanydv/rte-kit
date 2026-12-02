import { useSyncExternalStore } from 'react';
import type { Format, RteInstance } from '@theranzanydv/rte-kit';

const NONE = () => () => {};

/** The live count of uploads in flight, for blocking a submit. `instance.uploads` is an external store. */
export function usePending(instance: RteInstance<Format> | null): number {
  return useSyncExternalStore(instance ? (fn) => instance.uploads.subscribe(fn) : NONE, () => instance?.uploads.pending ?? 0);
}
