import { createApp } from './app';
async function main() {
  const app = await createApp();
  await app.listen(Number(process.env.PORT || 3417), process.env.HOST || '127.0.0.1');
}
main().catch(() => {
  console.error('Falha ao iniciar a locadora. Verifique a configuração local.');
  process.exitCode = 1;
});
