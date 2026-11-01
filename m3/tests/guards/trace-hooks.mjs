// Node module hook (test only): records every module URL the process loads into $GUARD_TRACE_FILE.
import { register } from 'node:module';
register('./trace-resolve.mjs', import.meta.url, { data: { file: process.env.GUARD_TRACE_FILE } });
