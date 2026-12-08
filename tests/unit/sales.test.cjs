const { Sales } = require('../../backend/dist/sales');
const { BadRequestException, ConflictException, NotFoundException } = require('@nestjs/common');
const { InsufficientStock } = require('../../backend/dist/errors');

const saleId = 'bbbbbbbb-1111-4111-8111-111111111111';
const card = { productId: 'aaaaaaaa-1111-4111-8111-111111111111', quantity: 1 };
const film = { productId: 'aaaaaaaa-2222-4222-8222-222222222222', quantity: 3 };

function checkoutFixture() {
  const tx = {
    sale: { createMany: jest.fn(), findUniqueOrThrow: jest.fn() },
    product: { updateManyAndReturn: jest.fn(), findUnique: jest.fn() },
    saleItem: { create: jest.fn() },
  };
  const db = { $transaction: jest.fn((work) => work(tx)) };
  const sales = new Sales(db);
  return { tx, db, buy: (items) => sales.checkout({ requestId: saleId.toUpperCase(), items }) };
}
test('produtos repetidos são recusados antes de abrir a transação', () => {
  const { db, buy } = checkoutFixture();
  expect(() => buy([card, { ...card, quantity: 2 }])).toThrow(BadRequestException);
  expect(db.$transaction).not.toHaveBeenCalled();
});
test('reenviar os mesmos itens em outra ordem recupera o recibo sem baixar estoque', async () => {
  const { tx, buy } = checkoutFixture();
  const receipt = { id: saleId, items: [card, film] };
  tx.sale.createMany.mockResolvedValue({ count: 0 });
  tx.sale.findUniqueOrThrow.mockResolvedValue(receipt);
  await expect(buy([film, card])).resolves.toEqual(receipt);
  expect(tx.sale.findUniqueOrThrow).toHaveBeenCalledWith(
    expect.objectContaining({ where: { id: saleId } }),
  );
  expect(tx.product.updateManyAndReturn).not.toHaveBeenCalled();
  expect(tx.saleItem.create).not.toHaveBeenCalled();
});
test.each([
  ['quantidade alterada', [{ ...card, quantity: 2 }, film]],
  ['produto substituído', [card, { ...film, productId: 'aaaaaaaa-3333-4333-8333-333333333333' }]],
  ['item removido', [card]],
])('a mesma chave com %s produz conflito', async (_, items) => {
  const { tx, buy } = checkoutFixture();
  tx.sale.createMany.mockResolvedValue({ count: 0 });
  tx.sale.findUniqueOrThrow.mockResolvedValue({ items: [card, film] });
  await expect(buy(items)).rejects.toThrow(ConflictException);
  expect(tx.product.updateManyAndReturn).not.toHaveBeenCalled();
});
test('uma venda nova reserva produtos em ordem de UUID e usa o preço do banco em cada linha', async () => {
  const { tx, buy } = checkoutFixture();
  tx.sale.createMany.mockResolvedValue({ count: 1 });
  tx.product.updateManyAndReturn
    .mockResolvedValueOnce([{ unitPrice: 2500 }])
    .mockResolvedValueOnce([{ unitPrice: 999 }]);
  await buy([film, card]);
  expect(tx.product.updateManyAndReturn.mock.calls.map(([op]) => op.where)).toEqual([
    { id: card.productId, stock: { gte: 1 } },
    { id: film.productId, stock: { gte: 3 } },
  ]);
  expect(tx.saleItem.create.mock.calls.map(([op]) => op.data)).toEqual([
    { saleId, ...card, unitPrice: 2500 },
    { saleId, ...film, unitPrice: 999 },
  ]);
});
test.each([0, 2])(
  'saldo insuficiente de %i identifica o produto e a quantidade para recuperação',
  async (stock) => {
    const { tx, buy } = checkoutFixture();
    tx.sale.createMany.mockResolvedValue({ count: 1 });
    tx.product.updateManyAndReturn.mockResolvedValue([]);
    tx.product.findUnique.mockResolvedValue({ id: film.productId, name: 'Filme', stock });
    const attempt = buy([film]);
    await expect(attempt).rejects.toBeInstanceOf(InsufficientStock);
    await expect(attempt).rejects.toMatchObject({
      productId: film.productId,
      productName: 'Filme',
      available: stock,
    });
    expect(tx.saleItem.create).not.toHaveBeenCalled();
  },
);
test('um produto desconhecido é distinguido de um produto esgotado', async () => {
  const { tx, buy } = checkoutFixture();
  tx.sale.createMany.mockResolvedValue({ count: 1 });
  tx.product.updateManyAndReturn.mockResolvedValue([]);
  tx.product.findUnique.mockResolvedValue(null);
  await expect(buy([card])).rejects.toThrow(NotFoundException);
});
