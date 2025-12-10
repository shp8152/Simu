import fs from 'fs';
import path from 'path';

const LOGFILE = path.resolve(process.cwd(), 'server.log');

export function logServer(msg: string, meta?: any) {
  const time = new Date().toISOString();
  const line = `[${time}] ${msg}` + (meta ? ` ${JSON.stringify(meta)}` : '') + '\n';
  try {
    fs.appendFileSync(LOGFILE, line);
  } catch (e) {
    // ignore
  }
  console.log(line.trim());
}

export default { logServer };
