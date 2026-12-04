const { test, expect } = require('@playwright/test');
const { mkdir } = require('node:fs/promises');
const password = process.env.E2E_OPERATOR_PASSWORD;
async function ensureOperator(page) {
  if ((await (await page.request.get('/api/auth/session')).json()).needsSetup) {
    await page.request.post('/api/auth/setup', { data: { name: 'Operador Demo', password } });
    await page.request.post('/api/auth/logout');
  }
}
test('primeiro acesso e fluxo completo da locação no desktop', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.getByLabel('Nome do operador').fill('Operador Demo');
  await page.getByLabel('Criar senha').fill(password);
  await page.getByRole('button', { name: 'Criar acesso' }).click();
  await expect(page.getByRole('heading', { name: 'Painel de locações' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Próximas retiradas' })).toBeVisible();
  if (process.env.WRITE_DEMO === '1') {
    await mkdir('docs/demo', { recursive: true });
    await page.screenshot({ path: 'docs/demo/painel.png' });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: 'docs/demo/celular.png', fullPage: true });
    await page.setViewportSize({ width: 1440, height: 900 });
  }
  await page.getByRole('link', { name: 'Clientes' }).click();
  await page.getByRole('button', { name: 'Novo cliente' }).click();
  await page.getByLabel('Nome do cliente').fill('Cliente navegador');
  await page.getByLabel('E-mail').fill('navegador@example.com');
  await page.getByLabel('Telefone').fill('1155550100');
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByRole('cell', { name: 'Cliente navegador', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Equipamentos' }).click();
  await page.getByRole('button', { name: 'Novo equipamento' }).click();
  await page.getByLabel('Nome do equipamento').fill('Projetor de teste');
  await page.getByLabel('Código de patrimônio').fill('PRJ-E2E');
  await page.getByRole('combobox', { name: 'Categoria', exact: true }).selectOption('PROJECTION');
  await page.getByLabel('Diária (R$)', { exact: true }).fill('125.90');
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByRole('cell', { name: 'PRJ-E2E' })).toBeVisible();
  await page.getByRole('link', { name: 'Reservas', exact: true }).click();
  await page.getByRole('button', { name: 'Nova reserva' }).click();
  await page
    .getByRole('combobox', { name: 'Equipamento disponível', exact: true })
    .selectOption({ label: 'PRJ-E2E · Projetor de teste' });
  await page
    .getByRole('combobox', { name: 'Cliente', exact: true })
    .selectOption({ label: 'Cliente navegador' });
  await page.getByRole('button', { name: 'Confirmar reserva' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.reload();
  const open = () =>
    page.getByRole('button', { name: 'Abrir reserva de Projetor de teste' }).click();
  await open();
  await page.getByRole('button', { name: 'Registrar retirada' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await open();
  await page.getByRole('button', { name: 'Registrar devolução' }).click();
  await expect(page.getByRole('row').filter({ hasText: 'PRJ-E2E' })).toContainText('Devolvida');
  await page.getByRole('button', { name: 'Sair' }).click();
  await expect(page.getByRole('heading', { name: 'Entrar na locadora' })).toBeVisible();
});
test('operação no celular, pesquisa, edição e exclusão de cadastro', async ({ page }) => {
  await ensureOperator(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByLabel('Senha', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Próximas retiradas' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await page.getByRole('link', { name: 'Clientes' }).click();
  await page.getByRole('button', { name: 'Novo cliente' }).click();
  await page.getByLabel('Nome do cliente').fill('Pessoa móvel');
  await page.getByLabel('E-mail').fill('mobile@example.com');
  await page.getByLabel('Telefone').fill('1155550101');
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('textbox', { name: 'Pesquisar' }).fill('Pessoa móvel');
  await expect(page.getByRole('cell', { name: 'Aurora Filmes', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Editar Pessoa móvel' }).click();
  await page.getByLabel('Nome do cliente').fill('Pessoa móvel B');
  await page.getByRole('button', { name: 'Salvar' }).click();
  await page.getByRole('button', { name: 'Excluir Pessoa móvel B' }).click();
  await page.getByRole('button', { name: 'Excluir cadastro', exact: true }).click();
  await expect(page.getByText('Nenhum resultado para esta busca.')).toBeVisible();
});
test('edição e cancelamento liberam a unidade e mantêm o histórico na interface', async ({
  page,
}) => {
  await ensureOperator(page);
  await page.request.post('/api/auth/login', { data: { password } });
  const agenda = await (await page.request.get('/api/rentals?q=PRJ-001')).json();
  const original = agenda.items.find((r) => r.status === 'RESERVED');
  await page.goto('/#rentals');
  await page.getByRole('button', { name: 'Abrir reserva de Epson PowerLite X49' }).click();
  await page.getByRole('button', { name: 'Editar', exact: true }).click();
  await expect(page.getByLabel('Equipamento disponível')).toHaveValue(/.+/);
  await page.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const saved = await (await page.request.get('/api/rentals/' + original.id)).json();
  expect([saved.startsAt, saved.endsAt]).toEqual([original.startsAt, original.endsAt]);
  await page.getByRole('button', { name: 'Abrir reserva de Epson PowerLite X49' }).click();
  await page.getByRole('button', { name: 'Cancelar reserva' }).click();
  await page.getByRole('button', { name: 'Confirmar cancelamento' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByLabel('Filtrar').selectOption('CANCELED');
  await expect(page.getByRole('row').filter({ hasText: 'Epson PowerLite X49' })).toContainText(
    'Cancelada',
  );
});
