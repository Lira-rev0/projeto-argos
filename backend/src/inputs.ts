import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsEmail,
  IsEnum,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { BadRequestException } from '@nestjs/common';
import { Category, RentalStatus } from '@prisma/client';

export const Trim = () =>
  Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));
export class CustomerInput {
  @ApiProperty({ minLength: 2, maxLength: 100 })
  @Trim()
  @IsString()
  @Length(2, 100)
  name!: string;
  @ApiProperty({ format: 'email', maxLength: 254 })
  @Trim()
  @IsEmail()
  @MaxLength(254)
  email!: string;
  @ApiProperty({
    example: '11955550100',
    description: 'De 8 a 15 dígitos, com espaços, parênteses, sinal de mais ou hífen.',
  })
  @Trim()
  @Matches(/^(?=(?:\D*\d){8,15}\D*$)\+?[\d ()-]{8,24}$/)
  phone!: string;
}
export class EquipmentInput {
  @ApiProperty({ minLength: 2, maxLength: 100 })
  @Trim()
  @IsString()
  @Length(2, 100)
  name!: string;
  @ApiProperty({ pattern: '^[a-zA-Z0-9][a-zA-Z0-9_-]{1,29}$', example: 'CAM-01' })
  @Trim()
  @Matches(/^[a-zA-Z0-9][a-zA-Z0-9_-]{1,29}$/)
  code!: string;
  @ApiProperty({ enum: Category })
  @IsEnum(Category)
  category!: Category;
  @ApiProperty({
    type: 'integer',
    minimum: 1,
    maximum: 100000000,
    description: 'Diária em centavos.',
  })
  @IsInt()
  @Min(1)
  @Max(100000000)
  dailyRate!: number;
}
export class RentalInput {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  equipmentId!: string;
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  customerId!: string;
  @ApiProperty({ format: 'date-time', description: 'Início inclusive, com fuso.' })
  @IsISO8601({ strict: true })
  @Matches(/(Z|[+-]\d{2}:\d{2})$/)
  startsAt!: string;
  @ApiProperty({
    format: 'date-time',
    description: 'Fim exclusivo, posterior ao início e no futuro ao gravar.',
  })
  @IsISO8601({ strict: true })
  @Matches(/(Z|[+-]\d{2}:\d{2})$/)
  endsAt!: string;
}
export class ListQuery {
  @ApiPropertyOptional({ maxLength: 120 })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(120)
  q?: string;
  @ApiPropertyOptional({ type: 'integer', default: 1, minimum: 1, maximum: 1000000 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000000)
  page = 1;
  @ApiPropertyOptional({ type: 'integer', default: 12, minimum: 1, maximum: 100 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  size = 12;
}
export class EquipmentQuery extends ListQuery {
  @ApiPropertyOptional({ enum: Category })
  @IsOptional()
  @IsEnum(Category)
  category?: Category;
  @ApiPropertyOptional({
    format: 'date-time',
    description: 'Início da consulta de disponibilidade. Envie junto com to.',
  })
  @IsOptional()
  @IsISO8601({ strict: true })
  @Matches(/(Z|[+-]\d{2}:\d{2})$/)
  from?: string;
  @ApiPropertyOptional({
    format: 'date-time',
    description: 'Fim da consulta de disponibilidade. Envie junto com from.',
  })
  @IsOptional()
  @IsISO8601({ strict: true })
  @Matches(/(Z|[+-]\d{2}:\d{2})$/)
  to?: string;
  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Reserva desconsiderada na consulta de disponibilidade.',
  })
  @IsOptional()
  @IsUUID()
  except?: string;
}
export class RentalQuery extends ListQuery {
  @ApiPropertyOptional({ enum: RentalStatus })
  @IsOptional()
  @IsEnum(RentalStatus)
  status?: RentalStatus;
}
export class LoginInput {
  @ApiProperty({ format: 'password', writeOnly: true, minLength: 1, maxLength: 128 })
  @IsString()
  @Length(1, 128)
  password!: string;
}
export class SetupInput {
  @ApiProperty({ minLength: 2, maxLength: 80 })
  @Trim()
  @IsString()
  @Length(2, 80)
  name!: string;
  @ApiProperty({ format: 'password', writeOnly: true, minLength: 10, maxLength: 128 })
  @IsString()
  @Length(10, 128)
  password!: string;
}
export function period(from: string, to: string) {
  const startsAt = new Date(from),
    endsAt = new Date(to);
  if (!(startsAt < endsAt)) throw new BadRequestException('O fim precisa ser posterior ao início.');
  return { startsAt, endsAt };
}
export function pagination({ page, size }: ListQuery) {
  return { skip: (page - 1) * size, take: size };
}
export function pageOf<T>(items: T[], total: number, query: ListQuery) {
  return { items, total, page: query.page, size: query.size };
}
