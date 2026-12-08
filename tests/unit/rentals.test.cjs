const { BadRequestException, ConflictException } = require('@nestjs/common');
const { Rentals } = require('../../backend/dist/rentals');
const { period } = require('../../backend/dist/inputs');
const start = '2030-02-11T10:00:00-03:00',
  end = '2030-02-11T15:00:00Z';
test('o período compara instantes mesmo quando os fusos são diferentes', () => {
  expect(period(start, end)).toEqual({
    startsAt: new Date('2030-02-11T13:00:00Z'),
    endsAt: new Date(end),
  });
});
test.each([
  ['mesmo instante', '2030-02-11T13:00:00Z'],
  ['fim anterior', '2030-02-11T12:59:59Z'],
])('recusa período com %s', (_, until) => {
  expect(() => period(start, until)).toThrow(BadRequestException);
});
describe('reagendamento', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2030-02-01T00:00:00Z'));
  });
  afterEach(() => jest.useRealTimers());
  test.each([
    ['mesma unidade', 'cam-1', 2500],
    ['troca de unidade', 'cam-2', 4000],
  ])('%s aplica a diária correta', async (_, equipmentId, expected) => {
    const tx = {
      equipment: {
        findUniqueOrThrow: jest.fn().mockResolvedValue({ id: equipmentId, dailyRate: 4000 }),
      },
      customer: { findUniqueOrThrow: jest.fn() },
      rental: {
        findUniqueOrThrow: jest
          .fn()
          .mockResolvedValue({ equipmentId: 'cam-1', rateAtRental: 2500 }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    };
    const service = new Rentals({ $transaction: (work) => work(tx) });
    await service.save(
      { equipmentId, customerId: 'cliente', startsAt: start, endsAt: end },
      'reserva',
    );
    expect(tx.rental.updateMany).toHaveBeenCalledWith({
      where: { id: 'reserva', status: 'RESERVED' },
      data: {
        equipmentId,
        customerId: 'cliente',
        startsAt: new Date(start),
        endsAt: new Date(end),
        rateAtRental: expected,
      },
    });
  });
  test('fim já vencido é recusado antes da persistência', async () => {
    const db = { $transaction: jest.fn() };
    await expect(
      new Rentals(db).save({ startsAt: '2029-01-01T00:00:00Z', endsAt: '2029-01-02T00:00:00Z' }),
    ).rejects.toThrow(BadRequestException);
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});
test.each([
  ['RETURNED', 'RESERVED'],
  ['OUT', 'CANCELED'],
  ['CANCELED', 'OUT'],
])('transição para %s a partir de %s é recusada', async (next, current) => {
  const rental = {
    findUniqueOrThrow: jest.fn().mockResolvedValue({ status: current }),
    updateMany: jest.fn(),
  };
  const service = new Rentals({ $transaction: (work) => work({ rental }) });
  await expect(service.transition('reserva', next)).rejects.toThrow(ConflictException);
  expect(rental.updateMany).not.toHaveBeenCalled();
});
