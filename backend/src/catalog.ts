import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  CustomerInput,
  EquipmentInput,
  EquipmentQuery,
  ListQuery,
  pageOf,
  pagination,
  period,
} from './inputs';
import { Db } from './db';

const contains = (value: string) => ({ contains: value, mode: 'insensitive' as const });
@Controller('customers')
export class CustomersController {
  constructor(private db: Db) {}
  @Get() async list(@Query() q: ListQuery) {
    const match = contains(q.q ?? '');
    const where = { OR: [{ name: match }, { email: match }, { phone: match }] };
    const [items, total] = await this.db.$transaction([
      this.db.customer.findMany({
        where,
        ...pagination(q),
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      }),
      this.db.customer.count({ where }),
    ]);
    return pageOf(items, total, q);
  }
  @Get(':id') get(@Param('id', ParseUUIDPipe) id: string) {
    return this.db.customer.findUniqueOrThrow({ where: { id } });
  }
  @Post() create(@Body() value: CustomerInput) {
    return this.db.customer.create({ data: { ...value, email: value.email.toLowerCase() } });
  }
  @Put(':id') edit(@Param('id', ParseUUIDPipe) id: string, @Body() value: CustomerInput) {
    return this.db.customer.update({
      where: { id },
      data: { ...value, email: value.email.toLowerCase() },
    });
  }
  @Delete(':id') @HttpCode(204) async remove(@Param('id', ParseUUIDPipe) id: string) {
    await this.db.customer.delete({ where: { id } });
  }
}
@Controller('equipment')
export class EquipmentController {
  constructor(private db: Db) {}
  @Get() async list(@Query() q: EquipmentQuery) {
    const match = contains(q.q ?? '');
    const where: Prisma.EquipmentWhereInput = {
      category: q.category,
      OR: [{ name: match }, { code: match }],
    };
    if (q.from || q.to) {
      if (!q.from || !q.to) throw new BadRequestException('Informe o início e o fim da consulta.');
      const { startsAt, endsAt } = period(q.from, q.to);
      where.rentals = {
        none: {
          id: q.except ? { not: q.except } : undefined,
          status: { in: ['RESERVED', 'OUT'] },
          startsAt: { lt: endsAt },
          endsAt: { gt: startsAt },
        },
      };
    }
    const [items, total] = await this.db.$transaction([
      this.db.equipment.findMany({
        where,
        ...pagination(q),
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      }),
      this.db.equipment.count({ where }),
    ]);
    return pageOf(items, total, q);
  }
  @Get(':id') get(@Param('id', ParseUUIDPipe) id: string) {
    return this.db.equipment.findUniqueOrThrow({ where: { id } });
  }
  @Post() create(@Body() value: EquipmentInput) {
    return this.db.equipment.create({ data: { ...value, code: value.code.toUpperCase() } });
  }
  @Put(':id') edit(@Param('id', ParseUUIDPipe) id: string, @Body() value: EquipmentInput) {
    return this.db.equipment.update({
      where: { id },
      data: { ...value, code: value.code.toUpperCase() },
    });
  }
  @Delete(':id') @HttpCode(204) async remove(@Param('id', ParseUUIDPipe) id: string) {
    await this.db.equipment.delete({ where: { id } });
  }
}
