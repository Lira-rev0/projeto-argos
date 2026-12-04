import { PrismaClient } from '@prisma/client';
const db = new PrismaClient();
const uuid = (group, n) =>
  'ac000000-0000-4000-8000-' + (group * 100 + n).toString().padStart(12, '0');
const equipment = [
  ['Sony Alpha A7 IV', 'CAM-001', 'CAMERA', 22000],
  ['Canon EOS R6', 'CAM-002', 'CAMERA', 21000],
  ['Epson PowerLite X49', 'PRJ-001', 'PROJECTION', 16000],
  ['Sony FE 24–70 mm', 'OBJ-001', 'LENS', 11000],
  ['RØDE Wireless GO II', 'AUD-001', 'AUDIO', 8500],
  ['Zoom H6', 'AUD-002', 'AUDIO', 9500],
  ['Aputure Light Storm 300d', 'LUZ-001', 'LIGHT', 17000],
  ['Manfrotto 055', 'ACE-001', 'OTHER', 4500],
];
const customers = [
  'Estúdio Horizonte',
  'Coletivo Prisma',
  'Aurora Filmes',
  'Cena Aberta',
  'Luz de Rua',
];
const hour = 3600000;
const now = new Date();
const rentals = [
  { unit: 2, person: 0, start: -2, end: 24, out: false },
  { unit: 0, person: 1, start: 4, end: 52, out: false },
  { unit: 4, person: 2, start: 23, end: 47, out: false },
  { unit: 1, person: 2, start: -24, end: 4, out: true },
  { unit: 6, person: 3, start: -48, end: -1, out: true },
];
try {
  await db.$transaction(async (tx) => {
    for (const [i, [name, code, category, dailyRate]] of equipment.entries())
      await tx.equipment.upsert({
        where: { id: uuid(1, i) },
        create: { id: uuid(1, i), name, code, category, dailyRate },
        update: {},
      });
    for (const [i, name] of customers.entries())
      await tx.customer.upsert({
        where: { id: uuid(2, i) },
        create: {
          id: uuid(2, i),
          name,
          email: 'contato' + i + '@example.com',
          phone: '(11) 5555-010' + i,
        },
        update: {},
      });
    for (const [i, r] of rentals.entries()) {
      const startsAt = new Date(+now + r.start * hour);
      await tx.rental.upsert({
        where: { id: uuid(3, i) },
        update: {},
        create: {
          id: uuid(3, i),
          equipmentId: uuid(1, r.unit),
          customerId: uuid(2, r.person),
          startsAt,
          endsAt: new Date(+now + r.end * hour),
          status: r.out ? 'OUT' : 'RESERVED',
          pickedUpAt: r.out ? startsAt : null,
          rateAtRental: equipment[r.unit][3],
        },
      });
    }
  });
  console.log('Dados fictícios disponíveis.');
} finally {
  await db.$disconnect();
}
