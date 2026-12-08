import {
  ApiTags,
  ApiOperation,
  ApiBadRequestResponse,
  ApiParam,
  ApiOkResponse,
  ApiNotFoundResponse,
  ApiCreatedResponse,
  ApiConflictResponse,
} from '@nestjs/swagger';
import { ApiSession, RentalRecord, ApiPage, ApiProblem, Overview } from './api-docs';
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  Injectable,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { Prisma, RentalStatus } from '@prisma/client';
import { Db } from './db';
import { pageOf, pagination, period, RentalInput, RentalQuery } from './inputs';

const details = { customer: true, equipment: true } as const;
@Injectable()
export class Rentals {
  constructor(private db: Db) {}
  async list(q: RentalQuery) {
    const match = { contains: q.q ?? '', mode: 'insensitive' as const };
    const where: Prisma.RentalWhereInput = {
      status: q.status,
      OR: [
        { customer: { name: match } },
        { equipment: { name: match } },
        { equipment: { code: match } },
      ],
    };
    const [items, total] = await this.db.$transaction([
      this.db.rental.findMany({
        where,
        ...pagination(q),
        include: details,
        orderBy: [{ startsAt: 'desc' }, { id: 'asc' }],
      }),
      this.db.rental.count({ where }),
    ]);
    return pageOf(items, total, q);
  }
  get(id: string) {
    return this.db.rental.findUniqueOrThrow({ where: { id }, include: details });
  }
  async save(input: RentalInput, id?: string) {
    const dates = period(input.startsAt, input.endsAt);
    if (dates.endsAt <= new Date())
      throw new BadRequestException('A devolução prevista deve estar no futuro.');
    return this.db.$transaction(async (tx) => {
      const equipment = await tx.equipment.findUniqueOrThrow({ where: { id: input.equipmentId } });
      await tx.customer.findUniqueOrThrow({
        where: { id: input.customerId },
        select: { id: true },
      });
      const data = { ...dates, equipmentId: equipment.id, customerId: input.customerId };
      if (!id)
        return tx.rental.create({
          data: { ...data, rateAtRental: equipment.dailyRate },
          include: details,
        });
      const previous = await tx.rental.findUniqueOrThrow({ where: { id } });
      const changed = await tx.rental.updateMany({
        where: { id, status: 'RESERVED' },
        data: {
          ...data,
          rateAtRental:
            previous.equipmentId === equipment.id ? previous.rateAtRental : equipment.dailyRate,
        },
      });
      if (!changed.count)
        throw new ConflictException('Só reservas aguardando retirada podem ser editadas.');
      return tx.rental.findUniqueOrThrow({ where: { id }, include: details });
    });
  }
  async transition(id: string, next: 'OUT' | 'RETURNED' | 'CANCELED') {
    const now = new Date();
    const previous: RentalStatus = next === 'RETURNED' ? 'OUT' : 'RESERVED';
    return this.db.$transaction(async (tx) => {
      const current = await tx.rental.findUniqueOrThrow({ where: { id } });
      if (current.status !== previous)
        throw new ConflictException('A situação atual da reserva impede esta ação.');
      const where: Prisma.RentalWhereInput = { id, status: previous };
      if (next === 'OUT') Object.assign(where, { startsAt: { lte: now }, endsAt: { gt: now } });
      const changed = await tx.rental.updateMany({
        where,
        data: {
          status: next,
          pickedUpAt: next === 'OUT' ? now : undefined,
          returnedAt: next === 'RETURNED' ? now : undefined,
        },
      });
      if (!changed.count)
        throw new ConflictException('Confira a situação e o período de retirada da reserva.');
      return tx.rental.findUniqueOrThrow({ where: { id }, include: details });
    });
  }
  async overview() {
    const now = new Date();
    const [equipment, customers, reserved, out, overdue, pickups, returns] =
      await this.db.$transaction(
        [
          this.db.equipment.count(),
          this.db.customer.count(),
          this.db.rental.count({ where: { status: 'RESERVED' } }),
          this.db.rental.count({ where: { status: 'OUT' } }),
          this.db.rental.count({ where: { status: 'OUT', endsAt: { lt: now } } }),
          this.db.rental.findMany({
            where: { status: 'RESERVED', endsAt: { gt: now } },
            include: details,
            orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
            take: 6,
          }),
          this.db.rental.findMany({
            where: { status: 'OUT' },
            include: details,
            orderBy: [{ endsAt: 'asc' }, { id: 'asc' }],
            take: 6,
          }),
        ],
        { isolationLevel: 'RepeatableRead' },
      );
    return { equipment, customers, reserved, out, overdue, pickups, returns };
  }
}
@ApiTags('Reservas')
@ApiSession()
@Controller('rentals')
export class RentalsController {
  constructor(private rentals: Rentals) {}
  @ApiOperation({ summary: 'Listar reservas' })
  @ApiPage(RentalRecord)
  @ApiBadRequestResponse({ description: 'Parâmetro, campo ou período inválido.', type: ApiProblem })
  @Get()
  list(@Query() q: RentalQuery) {
    return this.rentals.list(q);
  }
  @ApiOperation({ summary: 'Consultar reserva' })
  @ApiParam({ name: 'id', format: 'uuid', type: String })
  @ApiOkResponse({ description: 'Consultar reserva.', type: RentalRecord })
  @ApiBadRequestResponse({ description: 'Parâmetro, campo ou período inválido.', type: ApiProblem })
  @ApiNotFoundResponse({ description: 'Cadastro ou pedido não encontrado.', type: ApiProblem })
  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.rentals.get(id);
  }
  @ApiOperation({ summary: 'Reservar uma unidade disponível no período' })
  @ApiCreatedResponse({
    description: 'Reservar uma unidade disponível no período.',
    type: RentalRecord,
  })
  @ApiBadRequestResponse({ description: 'Parâmetro, campo ou período inválido.', type: ApiProblem })
  @ApiNotFoundResponse({ description: 'Cadastro ou pedido não encontrado.', type: ApiProblem })
  @ApiConflictResponse({
    description: 'A solicitação conflita com o cadastro ou com a situação atual.',
    type: ApiProblem,
  })
  @Post()
  create(@Body() input: RentalInput) {
    return this.rentals.save(input);
  }
  @ApiOperation({ summary: 'Reagendar uma reserva que aguarda retirada' })
  @ApiParam({ name: 'id', format: 'uuid', type: String })
  @ApiOkResponse({ description: 'Reagendar uma reserva que aguarda retirada.', type: RentalRecord })
  @ApiBadRequestResponse({ description: 'Parâmetro, campo ou período inválido.', type: ApiProblem })
  @ApiNotFoundResponse({ description: 'Cadastro ou pedido não encontrado.', type: ApiProblem })
  @ApiConflictResponse({
    description: 'A solicitação conflita com o cadastro ou com a situação atual.',
    type: ApiProblem,
  })
  @Put(':id')
  edit(@Param('id', ParseUUIDPipe) id: string, @Body() input: RentalInput) {
    return this.rentals.save(input, id);
  }
  @ApiOperation({ summary: 'Registrar retirada dentro do período reservado' })
  @ApiParam({ name: 'id', format: 'uuid', type: String })
  @ApiOkResponse({
    description: 'Registrar retirada dentro do período reservado.',
    type: RentalRecord,
  })
  @ApiBadRequestResponse({ description: 'Parâmetro, campo ou período inválido.', type: ApiProblem })
  @ApiNotFoundResponse({ description: 'Cadastro ou pedido não encontrado.', type: ApiProblem })
  @ApiConflictResponse({
    description: 'A solicitação conflita com o cadastro ou com a situação atual.',
    type: ApiProblem,
  })
  @Patch(':id/pickup')
  pickup(@Param('id', ParseUUIDPipe) id: string) {
    return this.rentals.transition(id, 'OUT');
  }
  @ApiOperation({ summary: 'Registrar devolução de uma unidade em locação' })
  @ApiParam({ name: 'id', format: 'uuid', type: String })
  @ApiOkResponse({
    description: 'Registrar devolução de uma unidade em locação.',
    type: RentalRecord,
  })
  @ApiBadRequestResponse({ description: 'Parâmetro, campo ou período inválido.', type: ApiProblem })
  @ApiNotFoundResponse({ description: 'Cadastro ou pedido não encontrado.', type: ApiProblem })
  @ApiConflictResponse({
    description: 'A solicitação conflita com o cadastro ou com a situação atual.',
    type: ApiProblem,
  })
  @Patch(':id/return')
  giveBack(@Param('id', ParseUUIDPipe) id: string) {
    return this.rentals.transition(id, 'RETURNED');
  }
  @ApiOperation({ summary: 'Cancelar reserva e manter o histórico' })
  @ApiParam({ name: 'id', format: 'uuid', type: String })
  @ApiOkResponse({ description: 'Cancelar reserva e manter o histórico.', type: RentalRecord })
  @ApiBadRequestResponse({ description: 'Parâmetro, campo ou período inválido.', type: ApiProblem })
  @ApiNotFoundResponse({ description: 'Cadastro ou pedido não encontrado.', type: ApiProblem })
  @ApiConflictResponse({
    description: 'A solicitação conflita com o cadastro ou com a situação atual.',
    type: ApiProblem,
  })
  @Delete(':id')
  cancel(@Param('id', ParseUUIDPipe) id: string) {
    return this.rentals.transition(id, 'CANCELED');
  }
}
@ApiTags('Painel')
@ApiSession()
@Controller('overview')
export class OverviewController {
  constructor(private rentals: Rentals) {}
  @ApiOperation({ summary: 'Consultar totais, próximas retiradas e devoluções' })
  @ApiOkResponse({
    description: 'Consultar totais, próximas retiradas e devoluções.',
    type: Overview,
  })
  @Get()
  overview() {
    return this.rentals.overview();
  }
}
