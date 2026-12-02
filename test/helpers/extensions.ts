import type { AnyExtension } from '@tiptap/core';
import type { Preset } from '../../src/schema/types';
import { toExtensions } from '../../src/schema/to-extensions';

// The M1 suite builds editors from the shipped toExtensions, so a drift in it fails the round trips.
export function extensionsFor(preset: Preset): AnyExtension[] {
  return toExtensions(preset);
}
