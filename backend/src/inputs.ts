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

const Trim = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));
export class CustomerInput {
  @Trim() @IsString() @Length(2, 100) name!: string;
  @Trim() @IsEmail() @MaxLength(254) email!: string;
  @Trim() @Matches(/^(?=(?:\D*\d){8,15}\D*$)\+?[\d ()-]{8,24}$/) phone!: string;
}
export class EquipmentInput {
  @Trim() @IsString() @Length(2, 100) name!: string;
  @Trim() @Matches(/^[a-zA-Z0-9][a-zA-Z0-9_-]{1,29}$/) code!: string;
  @IsEnum(Category) category!: Category;
  @IsInt() @Min(1) @Max(100000000) dailyRate!: number;
}
export class RentalInput {
  @IsUUID() equipmentId!: string;
  @IsUUID() customerId!: string;
  @IsISO8601({ strict: true }) @Matches(/(Z|[+-]\d{2}:\d{2})$/) startsAt!: string;
  @IsISO8601({ strict: true }) @Matches(/(Z|[+-]\d{2}:\d{2})$/) endsAt!: string;
}
export class ListQuery {
  @IsOptional() @Trim() @IsString() @MaxLength(120) q?: string;
  @Type(() => Number) @IsInt() @Min(1) @Max(1000000) page = 1;
  @Type(() => Number) @IsInt() @Min(1) @Max(100) size = 12;
}
export class EquipmentQuery extends ListQuery {
  @IsOptional() @IsEnum(Category) category?: Category;
  @IsOptional() @IsISO8601({ strict: true }) @Matches(/(Z|[+-]\d{2}:\d{2})$/) from?: string;
  @IsOptional() @IsISO8601({ strict: true }) @Matches(/(Z|[+-]\d{2}:\d{2})$/) to?: string;
  @IsOptional() @IsUUID() except?: string;
}
export class RentalQuery extends ListQuery {
  @IsOptional() @IsEnum(RentalStatus) status?: RentalStatus;
}
export class LoginInput {
  @IsString() @Length(1, 128) password!: string;
}
export class SetupInput {
  @Trim() @IsString() @Length(2, 80) name!: string;
  @IsString() @Length(10, 128) password!: string;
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
