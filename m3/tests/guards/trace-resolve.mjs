import { appendFileSync } from 'node:fs';
let file;
export function initialize(data) { file = data && data.file; }
export async function resolve(specifier, context, next) {
  const r = await next(specifier, context);
  if (file) appendFileSync(file, r.url + '\n');
  return r;
}
