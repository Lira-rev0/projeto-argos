import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createServer } from 'node:net';

if (existsSync('.env')) process.loadEnvFile('.env');
const suite = process.argv[2];
if (!['api', 'browser', 'all'].includes(suite)) throw new Error('Suíte inválida.');
if (!process.env.DATABASE_URL)
  throw new Error('Configure DATABASE_URL para o PostgreSQL de desenvolvimento.');
function run(file, args, env) {
  return new Promise((ok, fail) => {
    const child = spawn(process.execPath, [file, ...args], { env, stdio: 'inherit' });
    child.once('error', fail);
    child.once('exit', (code) =>
      code === 0 ? ok() : fail(new Error('Verificação falhou com código ' + code)),
    );
  });
}
async function port() {
  const socket = createServer();
  await new Promise((ok, fail) => {
    socket.once('error', fail);
    socket.listen(0, '127.0.0.1', ok);
  });
  const number = socket.address().port;
  await new Promise((ok) => socket.close(ok));
  return String(number);
}
async function verify(kind) {
  const url = new URL(process.env.DATABASE_URL);
  const name = 'acervo_test_' + randomUUID().replaceAll('-', '');
  const admin = new Client({ connectionString: url.toString() });
  await admin.connect();
  let created = false;
  try {
    await admin.query('CREATE DATABASE "' + name + '"');
    created = true;
    url.pathname = '/' + name;
    const env = {
      ...process.env,
      DATABASE_URL: url.toString(),
      HOST: '127.0.0.1',
      PORT: await port(),
    };
    await run('node_modules/prisma/build/index.js', ['migrate', 'deploy'], env);
    if (kind === 'api')
      await run(
        'node_modules/jest/bin/jest.js',
        ['--runInBand', '--config', 'tests/jest.config.cjs'],
        env,
      );
    else {
      await run('scripts/seed.mjs', [], env);
      await run(
        'node_modules/playwright/cli.js',
        ['test', '--config', 'tests/playwright.config.cjs'],
        {
          ...env,
          E2E_OPERATOR_PASSWORD: randomUUID(),
          WRITE_DEMO: process.argv.includes('--demo') ? '1' : '0',
        },
      );
    }
  } finally {
    try {
      if (created) await admin.query('DROP DATABASE "' + name + '" WITH (FORCE)');
    } finally {
      await admin.end();
    }
  }
}
for (const kind of suite === 'all' ? ['api', 'browser'] : [suite]) await verify(kind);
