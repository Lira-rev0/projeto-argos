const { test, expect } = require('@playwright/test');
const { copyFile, mkdir } = require('node:fs/promises');
const password = process.env.E2E_OPERATOR_PASSWORD;
async function useEarlierDraftFormat(page, key) {
  await page.evaluate((key) => {
    const draft = sessionStorage.getItem(key);
    if (!draft) throw new Error('Confirmação pendente ausente.');
    sessionStorage.setItem('locadora.' + key, draft);
    sessionStorage.removeItem(key);
  }, key);
}
async function ensureOperator(page) {
  if ((await (await page.request.get('/api/auth/session')).json()).needsSetup) {
    await page.request.post('/api/auth/setup', { data: { name: 'Operador Demo', password } });
    await page.request.post('/api/auth/logout');
  }
}
test('primeiro acesso e fluxo completo da locação no desktop', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await expect(page).toHaveTitle('Argos · Locadora');
  await expect(page.getByText('Argos.', { exact: true })).toBeVisible();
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
test('Swagger executa uma consulta protegida com a sessão do navegador', async ({ page }) => {
  await ensureOperator(page);
  expect((await page.request.post('/api/auth/login', { data: { password } })).ok()).toBe(true);
  const definition = await page.request.get('/api/openapi.json');
  expect(definition.ok()).toBe(true);
  await require('@apidevtools/swagger-parser').validate(await definition.json(), {
    resolve: { external: false },
  });
  await page.goto('/api/docs');
  await expect(page.getByRole('heading', { name: /Argos · API da locadora/ })).toBeVisible();
  const operation = page
    .locator('.opblock')
    .filter({ has: page.getByText('Listar produtos e saldos atuais', { exact: true }) });
  await operation.locator('.opblock-summary-control').click();
  await operation.getByRole('button', { name: 'Try it out' }).click();
  const reply = page.waitForResponse(
    (r) => new URL(r.url()).pathname === '/api/products' && r.request().method() === 'GET',
  );
  await operation.getByRole('button', { name: 'Execute', exact: true }).click();
  const response = await reply;
  expect(response.status()).toBe(200);
  expect(await response.json()).toMatchObject({ items: expect.any(Array), page: 1 });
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

test('balcão informa o produto esgotado e mantém os demais itens para concluir a venda', async ({
  page,
}, testInfo) => {
  await ensureOperator(page);
  await page.request.post('/api/auth/login', { data: { password } });
  const film = await (
    await page.request.post('/api/products', {
      data: { name: 'Filme de teste', code: 'FILME-E2E', stock: 2, unitPrice: 500 },
    })
  ).json();
  await page.goto('/');
  await page.getByRole('link', { name: 'Vendas' }).click();
  await page.getByRole('button', { name: 'Cadastrar produto' }).click();
  await page.getByLabel('Nome do produto').fill('Cartão SD');
  await page.getByLabel('Código', { exact: true }).fill('SD-E2E');
  await page.getByLabel('Preço unitário (R$)', { exact: true }).fill('19.90');
  await page.getByLabel('Estoque inicial').fill('0');
  await page.getByRole('button', { name: 'Salvar produto' }).click();
  await page.getByRole('button', { name: 'Repor Cartão SD' }).click();
  await page.getByLabel('Unidades recebidas').fill('1');
  await page.getByRole('button', { name: 'Registrar entrada' }).click();
  await page.getByRole('button', { name: 'Adicionar Cartão SD' }).click();
  await page.getByRole('button', { name: 'Adicionar Filme de teste' }).click();
  const {
    items: [card],
  } = await (await page.request.get('/api/products?q=SD-E2E')).json();
  // Another checkout sees the same unit while the first cart remains open.
  expect(
    (
      await page.request.post('/api/sales', {
        data: {
          requestId: require('node:crypto').randomUUID(),
          items: [{ productId: card.id, quantity: 1 }],
        },
      })
    ).status(),
  ).toBe(201);
  await page.getByRole('button', { name: 'Confirmar venda' }).click();
  await expect(page.getByRole('heading', { name: 'Produto indisponível' })).toBeFocused();
  await expect(page.getByText('Cartão SD não se encontra mais disponível.')).toBeVisible();
  const screenshot = testInfo.outputPath('produto-indisponivel.png');
  await page.screenshot({ path: screenshot });
  if (process.env.WRITE_DEMO === '1')
    await copyFile(screenshot, 'docs/demo/produto-indisponivel.png');
  await testInfo.attach('Produto indisponível', { path: screenshot, contentType: 'image/png' });
  await page.getByRole('button', { name: 'Remover e voltar ao pedido' }).click();
  await expect(page.getByRole('button', { name: 'Adicionar Cartão SD' })).toBeDisabled();
  await expect(page.getByRole('spinbutton', { name: 'Quantidade de Filme de teste' })).toHaveValue(
    '1',
  );
  await page.getByRole('button', { name: 'Confirmar venda' }).click();
  await expect(page.getByRole('heading', { name: 'Venda confirmada' })).toBeVisible();
  expect(
    (await (await page.request.get('/api/products?q=' + film.code)).json()).items[0].stock,
  ).toBe(1);
});

test('saldo parcial permite ajustar a quantidade e confirmar o pedido', async ({ page }) => {
  await ensureOperator(page);
  await page.request.post('/api/auth/login', { data: { password } });
  const product = await (
    await page.request.post('/api/products', {
      data: { name: 'Fita de marcação', code: 'FITA-E2E', stock: 3, unitPrice: 250 },
    })
  ).json();
  await page.goto('/#sales');
  await page.getByRole('button', { name: 'Adicionar Fita de marcação' }).click();
  await page.getByRole('spinbutton', { name: 'Quantidade de Fita de marcação' }).fill('3');
  expect(
    (
      await page.request.post('/api/sales', {
        data: {
          requestId: require('node:crypto').randomUUID(),
          items: [{ productId: product.id, quantity: 2 }],
        },
      })
    ).status(),
  ).toBe(201);
  await page.getByRole('button', { name: 'Confirmar venda' }).click();
  await expect(page.getByRole('heading', { name: 'Quantidade indisponível' })).toBeVisible();
  await page.getByRole('button', { name: 'Ajustar e voltar ao pedido' }).click();
  await expect(
    page.getByRole('spinbutton', { name: 'Quantidade de Fita de marcação' }),
  ).toHaveValue('1');
  await page.getByRole('button', { name: 'Confirmar venda' }).click();
  await expect(page.getByRole('heading', { name: 'Venda confirmada' })).toBeVisible();
  expect((await (await page.request.get('/api/products?q=FITA-E2E')).json()).items[0].stock).toBe(
    0,
  );
});

test('reabrir uma reposição após perda da resposta e recarga recupera a mesma entrada', async ({
  page,
}) => {
  await ensureOperator(page);
  await page.request.post('/api/auth/login', { data: { password } });
  const product = await (
    await page.request.post('/api/products', {
      data: { name: 'Pilha do balcão', code: 'PILHA-RETRY', stock: 0, unitPrice: 1500 },
    })
  ).json();
  const endpoint = '**/api/products/' + product.id + '/entries';
  const openEntry = () => page.getByRole('button', { name: 'Repor Pilha do balcão' }).click();
  await page.goto('/#sales');
  await openEntry();
  await page.getByLabel('Unidades recebidas').fill('5');
  let firstRequest;
  await page.route(
    endpoint,
    async (route) => {
      firstRequest = route.request().postDataJSON();
      expect((await route.fetch()).status()).toBe(201);
      await route.abort('failed');
    },
    { times: 1 },
  );
  await page.getByRole('button', { name: 'Registrar entrada' }).click();
  await expect(page.getByRole('button', { name: 'Retomar entrada' })).toBeEnabled();
  await useEarlierDraftFormat(page, 'pending-entry.v1.' + product.id);
  await page.reload();
  await openEntry();
  await expect(page.getByLabel('Unidades recebidas')).toHaveValue('5');
  const retry = page.waitForRequest(endpoint);
  await page.getByRole('button', { name: 'Retomar entrada' }).click();
  expect((await retry).postDataJSON()).toEqual(firstRequest);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('listitem').filter({ hasText: 'Pilha do balcão' })).toContainText(
    '5 em estoque',
  );
  await openEntry();
  await expect(page.getByRole('button', { name: 'Registrar entrada' })).toBeEnabled();
});

test('resposta perdida e recarga no celular recuperam a mesma venda', async ({ page }) => {
  await ensureOperator(page);
  await page.request.post('/api/auth/login', { data: { password } });
  await page.request.post('/api/products', {
    data: { name: 'Cabo de teste', code: 'CABO-RETRY', stock: 2, unitPrice: 899 },
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#sales');
  await page.getByRole('button', { name: 'Adicionar Cabo de teste' }).click();
  let saleId;
  await page.route(
    '**/api/sales',
    async (route) => {
      const result = await route.fetch();
      expect(result.status()).toBe(201);
      saleId = (await result.json()).id;
      await route.abort('failed');
    },
    { times: 1 },
  );
  await page.getByRole('button', { name: 'Confirmar venda' }).click();
  await expect(page.getByRole('button', { name: 'Retomar confirmação' })).toBeEnabled();
  await useEarlierDraftFormat(page, 'pending-sale.v1');
  await page.reload();
  await page.getByRole('button', { name: 'Retomar confirmação' }).click();
  await expect(page.getByText('Pedido ' + saleId)).toBeVisible();
  expect((await (await page.request.get('/api/products?q=CABO-RETRY')).json()).items[0].stock).toBe(
    1,
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});
