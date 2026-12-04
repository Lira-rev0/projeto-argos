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
