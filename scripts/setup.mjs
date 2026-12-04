import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
const password = randomBytes(24).toString('hex');
const content = [
  'POSTGRES_PASSWORD=' + password,
  'DATABASE_URL=postgresql://acervo:' + password + '@127.0.0.1:5417/acervo',
  'PORT=3417',
  'HOST=127.0.0.1',
  '',
].join('\n');
try {
  writeFileSync('.env', content, { flag: 'wx', mode: 0o600 });
  console.log('Configuração local criada.');
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
  console.log('Configuração local existente preservada.');
}
