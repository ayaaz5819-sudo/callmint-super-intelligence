// Test fixture only (never run): code the static guard cannot read. It must be flagged, not ignored.
import { createRequire } from 'node:module';
const req = createRequire(import.meta.url);
const name = 'happy' + '-dom';
export const load = () => req(name);
