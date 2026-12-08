const { createApp } = require('../backend/dist/app');
const { Db } = require('../backend/dist/db');
const request = require('supertest');
const { randomUUID } = require('node:crypto');
let app, db, user, http;
const pass = 'operador-ficticio-para-teste';
const hour = 3600000;
const iso = (h) => new Date(Date.now() + h * hour).toISOString();
const eq = () => ({
  name: 'Projetor portátil',
  category: 'PROJECTION',
  code: 'PRJ-' + randomUUID().slice(0, 8),
  dailyRate: 12500,
});
const client = () => ({
  name: 'Cliente de teste',
  email: randomUUID() + '@example.com',
  phone: '(11) 5555-0111',
});
async function fixture() {
  const equipment = (await user.post('/api/equipment').send(eq()).expect(201)).body;
  const customer = (await user.post('/api/customers').send(client()).expect(201)).body;
  return { equipmentId: equipment.id, customerId: customer.id, startsAt: iso(-1), endsAt: iso(5) };
}
beforeAll(async () => {
  app = await createApp(true);
  await app.init();
  db = app.get(Db);
  http = request(app.getHttpServer());
  user = request.agent(app.getHttpServer());
  await user
    .post('/api/auth/setup')
    .send({ name: 'Operador de teste', password: pass })
    .expect(201);
});
afterAll(async () => {
  await app?.close();
});
test('OpenAPI descreve as operações públicas e protegidas e o contrato de venda', async () => {
  const { body: doc } = await http
    .get('/api/openapi.json')
    .expect('Content-Type', /json/)
    .expect(200);
  const operations = {
    health: ['get'],
    'auth/session': ['get'],
    'auth/setup': ['post'],
    'auth/login': ['post'],
    'auth/logout': ['post'],
    customers: ['get', 'post'],
    'customers/{id}': ['get', 'put', 'delete'],
    equipment: ['get', 'post'],
    'equipment/{id}': ['get', 'put', 'delete'],
    rentals: ['get', 'post'],
    'rentals/{id}': ['get', 'put', 'delete'],
    'rentals/{id}/pickup': ['patch'],
    'rentals/{id}/return': ['patch'],
    overview: ['get'],
    products: ['get', 'post'],
    'products/{id}/entries': ['post'],
    sales: ['post'],
    'sales/{id}': ['get'],
  };
  expect(doc.components.securitySchemes.operator).toMatchObject({
    in: 'cookie',
    type: 'apiKey',
    name: 'acervo_session',
  });
  const publicRoutes = new Set(['health', 'auth/session', 'auth/login', 'auth/setup']);
  for (const [path, verbs] of Object.entries(operations)) {
    for (const verb of verbs) {
      const op = doc.paths['/api/' + path][verb];
      expect(op.summary).toBeTruthy();
      expect(op.security ?? []).toEqual(publicRoutes.has(path) ? [] : [{ operator: [] }]);
    }
  }
  const schemas = doc.components.schemas;
  const sale = doc.paths['/api/sales'].post;
  expect(sale.requestBody.content['application/json'].schema.$ref).toBe(
    '#/components/schemas/SaleInput',
  );
  expect(schemas.SaleInput.properties.items).toMatchObject({
    minItems: 1,
    maxItems: 50,
    items: { $ref: '#/components/schemas/ItemInput' },
  });
  expect(schemas.ItemInput.properties.quantity).toMatchObject({ type: 'integer', minimum: 1 });
  expect(sale.responses['201'].content['application/json'].schema.$ref).toBe(
    '#/components/schemas/Receipt',
  );
  expect(sale.responses['409'].content['application/json'].examples.esgotado.value).toMatchObject({
    code: 'INSUFFICIENT_STOCK',
    available: 0,
  });
  expect(schemas.StockEntryInput.required).toEqual(
    expect.arrayContaining(['requestId', 'quantity']),
  );
  expect(doc.paths['/api/auth/logout'].post.responses['204'].content).toBeUndefined();
  expect(schemas.SessionState.required).toEqual(expect.arrayContaining(['user', 'needsSetup']));
});

test('sessão protege o catálogo, impede um segundo operador e revoga o cookie ao sair', async () => {
  await http.get('/api/overview').expect(401);
  await http.post('/api/auth/setup').send({ name: 'Outra pessoa', password: pass }).expect(409);
  const session = request.agent(app.getHttpServer());
  await session.post('/api/auth/login').send({ password: 'senha incorreta' }).expect(401);
  const login = await session.post('/api/auth/login').send({ password: pass }).expect(200);
  expect(login.headers['set-cookie'][0]).toContain('HttpOnly');
  expect((await session.get('/api/auth/session')).body.user.name).toBe('Operador de teste');
  await session.post('/api/auth/logout').expect(204);
  await session.get('/api/customers').expect(401);
});
test('clientes têm CRUD completo, e-mail único, busca e paginação', async () => {
  const data = client();
  const { body } = await user.post('/api/customers').send(data).expect(201);
  await user
    .post('/api/customers')
    .send({ ...data, email: data.email.toUpperCase() })
    .expect(409);
  await user
    .put('/api/customers/' + body.id)
    .send({ ...data, name: 'Cliente atualizado' })
    .expect(200);
  expect((await user.get('/api/customers/' + body.id)).body.name).toBe('Cliente atualizado');
  const list = await user
    .get('/api/customers')
    .query({ q: data.email, size: 1, page: 1 })
    .expect(200);
  expect(list.body.items.map((x) => x.id)).toEqual([body.id]);
  await user.delete('/api/customers/' + body.id).expect(204);
  await user.get('/api/customers/' + body.id).expect(404);
});
test('equipamentos têm CRUD, preços em centavos e patrimônio único', async () => {
  const data = eq();
  const { body } = await user.post('/api/equipment').send(data).expect(201);
  await user
    .post('/api/equipment')
    .send({ ...data, code: data.code.toLowerCase() })
    .expect(409);
  await user
    .put('/api/equipment/' + body.id)
    .send({ ...data, dailyRate: 9900 })
    .expect(200);
  expect((await user.get('/api/equipment/' + body.id)).body.dailyRate).toBe(9900);
  await user
    .post('/api/equipment')
    .send({ ...eq(), dailyRate: 0 })
    .expect(400);
  await user.delete('/api/equipment/' + body.id).expect(204);
});
test('próximas retiradas incluem a janela em andamento e a futura mesmo com seis reservas vencidas', async () => {
  const input = await fixture();
  const slots = [-30, -28, -26, -24, -22, -20];
  const expired = await db.rental.createManyAndReturn({
    data: slots.map((start) => ({
      ...input,
      startsAt: iso(start),
      endsAt: iso(start + 1),
      rateAtRental: 12500,
    })),
  });
  const current = (await user.post('/api/rentals').send(input).expect(201)).body;
  const future = (
    await user
      .post('/api/rentals')
      .send({ ...input, startsAt: iso(6), endsAt: iso(8) })
      .expect(201)
  ).body;
  const { body } = await user.get('/api/overview').expect(200);
  expect(body.pickups.map((r) => r.id)).toEqual([current.id, future.id]);
  const history = await user.get('/api/rentals/' + expired[0].id).expect(200);
  expect(history.body.status).toBe('RESERVED');
});

test('duas reservas simultâneas sobrepostas produzem um 201 e um 409 no banco', async () => {
  const input = await fixture();
  const both = await Promise.all([
    user.post('/api/rentals').send(input),
    user.post('/api/rentals').send({ ...input, startsAt: iso(1), endsAt: iso(7) }),
  ]);
  expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
  expect(await db.rental.count({ where: { equipmentId: input.equipmentId } })).toBe(1);
  expect(both.find((r) => r.status === 409).body.message).toMatch(/período/);
});
test('períodos adjacentes são válidos, disponibilidade respeita a unidade e o cancelamento', async () => {
  const input = await fixture();
  const r = (await user.post('/api/rentals').send(input).expect(201)).body;
  await user
    .post('/api/rentals')
    .send({ ...input, startsAt: input.endsAt, endsAt: iso(10) })
    .expect(201);
  const query = { from: input.startsAt, to: input.endsAt, q: r.equipment.code };
  expect((await user.get('/api/equipment').query(query)).body.total).toBe(0);
  expect((await user.get('/api/equipment').query({ ...query, except: r.id })).body.total).toBe(1);
  await user.delete('/api/rentals/' + r.id).expect(200);
  expect((await user.get('/api/equipment').query(query)).body.total).toBe(1);
  expect((await user.get('/api/rentals/' + r.id)).body.status).toBe('CANCELED');
});
test('edição mantém a diária contratada e preserva o cadastro usado no histórico', async () => {
  const input = await fixture(),
    r = (await user.post('/api/rentals').send(input).expect(201)).body;
  const e = r.equipment;
  await user
    .put('/api/equipment/' + e.id)
    .send({ name: e.name, category: e.category, code: e.code, dailyRate: 19900 })
    .expect(200);
  const edit = await user
    .put('/api/rentals/' + r.id)
    .send({ ...input, endsAt: iso(9) })
    .expect(200);
  expect(edit.body.rateAtRental).toBe(12500);
  await user.delete('/api/equipment/' + e.id).expect(409);
  await user.delete('/api/customers/' + input.customerId).expect(409);
});
test('retirada e devolução são atômicas e preservam os horários e o histórico', async () => {
  const input = await fixture(),
    r = (await user.post('/api/rentals').send(input).expect(201)).body;
  const path = '/api/rentals/' + r.id;
  await user.patch(path + '/return').expect(409);
  const pickups = await Promise.all([user.patch(path + '/pickup'), user.patch(path + '/pickup')]);
  expect(pickups.map((p) => p.status).sort()).toEqual([200, 409]);
  await user.put(path).send(input).expect(409);
  await user.delete(path).expect(409);
  const returned = await user.patch(path + '/return').expect(200);
  expect(returned.body.status).toBe('RETURNED');
  expect(+new Date(returned.body.returnedAt)).toBeGreaterThanOrEqual(
    +new Date(returned.body.pickedUpAt),
  );
  await user.patch(path + '/return').expect(409);
  await user.post('/api/rentals').send(input).expect(201);
});
test('uma devolução atrasada impede a segunda retirada física', async () => {
  const input = await fixture();
  await db.rental.create({
    data: {
      ...input,
      startsAt: iso(-24),
      endsAt: iso(-8),
      pickedUpAt: iso(-23),
      status: 'OUT',
      rateAtRental: 12500,
    },
  });
  const r = (await user.post('/api/rentals').send(input).expect(201)).body;
  await user.patch('/api/rentals/' + r.id + '/pickup').expect(409);
  expect((await user.get('/api/overview')).body.overdue).toBeGreaterThan(0);
});
test('API rejeita inversão de datas, datas sem fuso, parâmetros inesperados e retirada antecipada', async () => {
  const input = await fixture();
  await user
    .post('/api/rentals')
    .send({ ...input, endsAt: input.startsAt })
    .expect(400);
  await user
    .post('/api/rentals')
    .send({ ...input, startsAt: '2026-12-01T12:00:00' })
    .expect(400);
  await user.get('/api/equipment').query({ from: input.startsAt }).expect(400);
  await user
    .post('/api/customers')
    .send({ ...client(), other: true })
    .expect(400);
  const r = (
    await user
      .post('/api/rentals')
      .send({ ...input, startsAt: iso(1) })
      .expect(201)
  ).body;
  await user.patch('/api/rentals/' + r.id + '/pickup').expect(409);
});
test('reagendamento em conflito preserva o período original', async () => {
  const input = await fixture();
  await user.post('/api/rentals').send(input).expect(201);
  const next = { ...input, startsAt: input.endsAt, endsAt: iso(15) };
  const r = (await user.post('/api/rentals').send(next).expect(201)).body;
  await user
    .put('/api/rentals/' + r.id)
    .send({ ...input, endsAt: next.endsAt })
    .expect(409);
  expect((await user.get('/api/rentals/' + r.id)).body.startsAt).toBe(next.startsAt);
});

async function consumable(stock = 1) {
  return (
    await user
      .post('/api/products')
      .send({
        name: 'Pilha recarregável',
        code: randomUUID().slice(0, 12),
        unitPrice: 1290,
        stock,
      })
      .expect(201)
  ).body;
}
const line = (p, quantity = 1) => ({ productId: p.id, quantity });
const order = (...items) => ({ requestId: randomUUID(), items });
const buy = (data) => user.post('/api/sales').send(data);
const balance = async (p) => (await db.product.findUniqueOrThrow({ where: { id: p.id } })).stock;

test('as duas compras aguardam a mesma última unidade no PostgreSQL e só uma é gravada', async () => {
  const { Client } = require('pg');
  const blocker = new Client({ connectionString: process.env.DATABASE_URL });
  const p = await consumable(),
    first = order(line(p)),
    second = order(line(p));
  await blocker.connect();
  let responses;
  try {
    await blocker.query('BEGIN');
    await blocker.query('SELECT id FROM "Product" WHERE id=$1 FOR UPDATE', [p.id]);
    responses = Promise.all([buy(first), buy(second)]);
    // Wait for both independent backend sessions to reach the contested UPDATE.
    const deadline = Date.now() + 8000;
    let waiting = 0;
    while (waiting < 2 && Date.now() < deadline) {
      const [row] = await db.$queryRaw`SELECT count(*)::int AS waiting FROM pg_stat_activity
        WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE 'UPDATE%Product%'`;
      waiting = row.waiting;
      if (waiting < 2) await new Promise((resolve) => setTimeout(resolve, 20));
    }
    expect(waiting).toBe(2);
  } finally {
    await blocker.query('ROLLBACK');
    await blocker.end();
  }
  const both = await responses;
  expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
  expect(both.find((r) => r.status === 409).body).toMatchObject({
    code: 'INSUFFICIENT_STOCK',
    available: 0,
    productId: p.id,
  });
  expect(await balance(p)).toBe(0);
  expect(await db.sale.count({ where: { id: { in: [first.requestId, second.requestId] } } })).toBe(
    1,
  );
  expect(await db.saleItem.count({ where: { productId: p.id } })).toBe(1);
  await buy(order(line(p))).expect(409);
});

test('estoque parcial no último item desfaz a venda e todas as baixas anteriores', async () => {
  const [a, b] = (await Promise.all([consumable(3), consumable(3)])).sort((p, q) =>
    p.id.localeCompare(q.id),
  );
  const cart = order(line(a, 2), line(b, 4));
  const failed = await buy(cart).expect(409);
  expect(failed.body).toMatchObject({ available: 3, productId: b.id });
  expect(await Promise.all([balance(a), balance(b)])).toEqual([3, 3]);
  expect(await db.sale.count({ where: { id: cart.requestId } })).toBe(0);
  expect(await db.saleItem.count({ where: { saleId: cart.requestId } })).toBe(0);
});

test('falha de persistência do item após a baixa aciona rollback real', async () => {
  const p = await consumable(7),
    cart = order(line(p, 3));
  // Fault injection is confined to the disposable integration database.
  await db.$executeRawUnsafe(
    'ALTER TABLE "SaleItem" ADD CONSTRAINT simulated_write_failure CHECK (false) NOT VALID',
  );
  try {
    await buy(cart).expect(500);
    expect(await balance(p)).toBe(7);
    expect(await db.sale.count({ where: { id: cart.requestId } })).toBe(0);
    expect(await db.saleItem.count({ where: { saleId: cart.requestId } })).toBe(0);
  } finally {
    await db.$executeRawUnsafe('ALTER TABLE "SaleItem" DROP CONSTRAINT simulated_write_failure');
  }
  await buy(cart).expect(201);
  expect(await balance(p)).toBe(4);
});

test('reentregas simultâneas e posteriores recuperam o recibo original, inclusive com itens reordenados', async () => {
  const a = await consumable(1),
    b = await consumable(2),
    cart = order(line(a), line(b, 2));
  const reversed = { ...cart, items: [...cart.items].reverse() };
  const both = await Promise.all([buy(cart), buy(reversed)]);
  expect(both.map((r) => r.status)).toEqual([201, 201]);
  expect(both[0].body).toEqual(both[1].body);
  expect(both[0].body.items).toHaveLength(2);
  expect(both[0].body.items.map((i) => i.unitPrice)).toEqual([1290, 1290]);
  expect((await buy(cart).expect(201)).body).toEqual(both[0].body);
  expect((await user.get('/api/sales/' + cart.requestId).expect(200)).body).toEqual(both[0].body);
  await buy({ ...cart, items: [line(b)] }).expect(409);
  expect(await Promise.all([balance(a), balance(b)])).toEqual([0, 0]);
  expect(await db.saleItem.count({ where: { saleId: cart.requestId } })).toBe(2);
});

test('estoque inicial e reposições concorrentes ficam registrados e podem ser vendidos', async () => {
  const p = await consumable(2);
  const entries = await Promise.all(
    [2, 3].map((quantity) =>
      user.post('/api/products/' + p.id + '/entries').send({ requestId: randomUUID(), quantity }),
    ),
  );
  expect(entries.map((e) => e.status)).toEqual([201, 201]);
  expect(await balance(p)).toBe(7);
  expect(await db.stockEntry.count({ where: { productId: p.id } })).toBe(3);
  const page = await user.get('/api/products').query({ q: p.code }).expect(200);
  expect(page.body.items[0]).toMatchObject({ id: p.id, stock: 7 });
  await buy(order(line(p, 7))).expect(201);
  expect(await balance(p)).toBe(0);
});

test('reentregas de uma reposição têm um único efeito e a chave identifica produto e quantidade', async () => {
  const product = await consumable(0);
  const other = await consumable(0);
  const entry = { requestId: randomUUID(), quantity: 5 };
  const post = (id, data) => user.post('/api/products/' + id + '/entries').send(data);
  const both = await Promise.all([post(product.id, entry), post(product.id, entry)]);
  expect(both.map((r) => [r.status, r.body.stock])).toEqual([
    [201, 5],
    [201, 5],
  ]);
  await post(product.id, { ...entry, requestId: entry.requestId.toUpperCase() }).expect(201);
  await post(product.id, { ...entry, quantity: 3 }).expect(409);
  await post(other.id, entry).expect(409);
  await post(product.id, { quantity: 5 }).expect(400);
  await post(product.id, { requestId: 'inválido', quantity: 5 }).expect(400);
  expect(await db.stockEntry.count({ where: { productId: product.id } })).toBe(1);
  expect(await Promise.all([balance(product), balance(other)])).toEqual([5, 0]);
  const next = await post(product.id, { ...entry, requestId: randomUUID() }).expect(201);
  expect(next.body.stock).toBe(10);
  expect((await post(product.id, entry).expect(201)).body.stock).toBe(10);
});

test('falha na reposição desfaz também o registro da chave e permite nova tentativa', async () => {
  const product = await consumable(0);
  await db.product.update({ where: { id: product.id }, data: { stock: 2147483647 } });
  const entry = { requestId: randomUUID(), quantity: 1 };
  const post = () => user.post('/api/products/' + product.id + '/entries').send(entry);
  await post().expect(409);
  expect(await db.stockEntry.count({ where: { productId: product.id } })).toBe(0);
  await buy(order(line(product))).expect(201);
  expect((await post().expect(201)).body.stock).toBe(2147483647);
  expect((await post().expect(201)).body.stock).toBe(2147483647);
  expect(await db.stockEntry.count({ where: { productId: product.id } })).toBe(1);
});

test('estoque e vendas exigem sessão e rejeitam pedidos inválidos antes de gravar', async () => {
  const p = await consumable();
  await http.get('/api/products').expect(401);
  await http
    .post('/api/sales')
    .send(order(line(p)))
    .expect(401);
  for (const items of [
    [],
    [line(p, 0)],
    [line(p, -2)],
    [line(p, 1.5)],
    [line(p), line(p)],
    [null],
    [{ ...line(p), unitPrice: 1 }],
  ]) {
    await buy({ requestId: randomUUID(), items }).expect(400);
  }
  await buy({ requestId: 'inválido', items: [line(p)] }).expect(400);
  await buy(order({ productId: randomUUID(), quantity: 1 })).expect(404);
  expect(await balance(p)).toBe(1);
});
