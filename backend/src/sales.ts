import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiProperty,
  ApiTags,
  ApiOperation,
  ApiBadRequestResponse,
  ApiCreatedResponse,
  ApiConflictResponse,
  ApiParam,
  ApiNotFoundResponse,
  ApiExtraModels,
  getSchemaPath,
  ApiOkResponse,
} from '@nestjs/swagger';
import { ApiSession, ProductRecord, ApiPage, ApiProblem, Receipt, StockConflict } from './api-docs';
import { Type, Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsObject,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { Db } from './db';
import { ListQuery, pagination, pageOf, Trim } from './inputs';
import { InsufficientStock } from './errors';

class ProductInput {
  @ApiProperty({ minLength: 2, maxLength: 100, example: 'Cartão SD' })
  @Trim()
  @IsString()
  @Length(2, 100)
  name!: string;
  @ApiProperty({ pattern: '^[A-Za-z0-9][A-Za-z0-9_-]{1,29}$', example: 'SD-32' })
  @Trim()
  @Matches(/^[A-Za-z0-9][A-Za-z0-9_-]{1,29}$/)
  code!: string;
  @ApiProperty({
    type: 'integer',
    minimum: 1,
    maximum: 100000000,
    description: 'Preço em centavos.',
  })
  @IsInt()
  @Min(1)
  @Max(100000000)
  unitPrice!: number;
  @ApiProperty({ type: 'integer', minimum: 0, maximum: 1000000 })
  @IsInt()
  @Min(0)
  @Max(1000000)
  stock!: number;
}
class Quantity {
  @ApiProperty({ type: 'integer', minimum: 1, maximum: 1000000 })
  @IsInt()
  @Min(1)
  @Max(1000000)
  quantity!: number;
}
class StockEntryInput extends Quantity {
  @ApiProperty({
    format: 'uuid',
    description: 'Identificador do recebimento. Reutilize no reenvio da mesma entrada.',
  })
  @IsUUID()
  requestId!: string;
}
class ItemInput extends Quantity {
  @ApiProperty({ format: 'uuid' })
  @Transform(({ value }) => (typeof value === 'string' ? value.toLowerCase() : value))
  @IsUUID()
  productId!: string;
}
class SaleInput {
  @ApiProperty({
    format: 'uuid',
    description: 'Chave de idempotência da venda. Reutilize ao reenviar o mesmo pedido.',
  })
  @IsUUID()
  requestId!: string;
  @ApiProperty({
    type: [ItemInput],
    minItems: 1,
    maxItems: 50,
    description: 'Uma linha por produto.',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => ItemInput)
  items!: ItemInput[];
}

@ApiTags('Estoque')
@ApiSession()
@Controller('products')
class ProductsController {
  constructor(private db: Db) {}
  @ApiOperation({ summary: 'Listar produtos e saldos atuais' })
  @ApiPage(ProductRecord)
  @ApiBadRequestResponse({ description: 'Parâmetro, campo ou período inválido.', type: ApiProblem })
  @Get()
  async list(@Query() query: ListQuery) {
    const match = { contains: query.q ?? '', mode: 'insensitive' as const };
    const where = { OR: [{ code: match }, { name: match }] };
    const [items, total] = await this.db.$transaction([
      this.db.product.findMany({
        where,
        ...pagination(query),
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      }),
      this.db.product.count({ where }),
    ]);
    return pageOf(items, total, query);
  }
  @ApiOperation({ summary: 'Cadastrar consumível e registrar estoque inicial' })
  @ApiCreatedResponse({
    description: 'Cadastrar consumível e registrar estoque inicial.',
    type: ProductRecord,
  })
  @ApiBadRequestResponse({ description: 'Parâmetro, campo ou período inválido.', type: ApiProblem })
  @ApiConflictResponse({
    description: 'A solicitação conflita com o cadastro ou com a situação atual.',
    type: ApiProblem,
  })
  @Post()
  create(@Body() input: ProductInput) {
    return this.db.product.create({
      data: {
        ...input,
        code: input.code.toUpperCase(),
        entries: input.stock ? { create: { quantity: input.stock } } : undefined,
      },
    });
  }
  @ApiOperation({ summary: 'Registrar reposição e somar ao saldo' })
  @ApiParam({ name: 'id', format: 'uuid', type: String })
  @ApiCreatedResponse({
    description: 'Produto com saldo atual. Reenviar a mesma entrada preserva o saldo.',
    type: ProductRecord,
  })
  @ApiBadRequestResponse({ description: 'Parâmetro, campo ou período inválido.', type: ApiProblem })
  @ApiNotFoundResponse({ description: 'Cadastro ou pedido não encontrado.', type: ApiProblem })
  @ApiConflictResponse({
    description: 'A solicitação conflita com o cadastro ou com a situação atual.',
    type: ApiProblem,
  })
  @Post(':id/entries')
  replenish(@Param('id', ParseUUIDPipe) id: string, @Body() input: StockEntryInput) {
    return this.db.$transaction(async (tx) => {
      const product = await tx.product.findUniqueOrThrow({ where: { id }, select: { id: true } });
      const inserted = await tx.stockEntry.createMany({
        data: [{ id: input.requestId, productId: product.id, quantity: input.quantity }],
        skipDuplicates: true,
      });
      if (!inserted.count) {
        const entry = await tx.stockEntry.findUniqueOrThrow({
          where: { id: input.requestId },
          include: { product: true },
        });
        if (entry.productId !== product.id || entry.quantity !== input.quantity)
          throw new ConflictException('Esta chave já identifica outra entrada.');
        return entry.product;
      }

      const [updated] = await tx.product.updateManyAndReturn({
        where: { id, stock: { lte: 2147483647 - input.quantity } },
        data: { stock: { increment: input.quantity } },
      });
      if (!updated) throw new ConflictException('O saldo excederia a capacidade do estoque.');
      return updated;
    });
  }
}

const receipt = {
  items: {
    orderBy: { productId: 'asc' as const },
    include: { product: { select: { name: true, code: true } } },
  },
};

@Injectable()
export class Sales {
  constructor(private db: Db) {}
  checkout(input: SaleInput) {
    // All orders acquire product locks in the same order, regardless of cart order.
    const items = [...input.items].sort((a, b) => a.productId.localeCompare(b.productId));
    if (new Set(items.map((i) => i.productId)).size !== items.length) {
      throw new BadRequestException('Use uma linha por produto.');
    }
    const id = input.requestId.toLowerCase();
    return this.db.$transaction(async (tx) => {
      // The unique key also serializes concurrent deliveries of the same request.
      const inserted = await tx.sale.createMany({ data: [{ id }], skipDuplicates: true });
      if (!inserted.count) {
        const existing = await tx.sale.findUniqueOrThrow({ where: { id }, include: receipt });
        if (
          existing.items.length !== items.length ||
          items.some(
            (line, index) =>
              line.productId !== existing.items[index].productId ||
              line.quantity !== existing.items[index].quantity,
          )
        ) {
          throw new ConflictException('Esta chave já identifica outro pedido.');
        }
        return existing;
      }
      for (const line of items) {
        const [product] = await tx.product.updateManyAndReturn({
          where: { id: line.productId, stock: { gte: line.quantity } },
          data: { stock: { decrement: line.quantity } },
        });
        if (!product) {
          const current = await tx.product.findUnique({ where: { id: line.productId } });
          if (!current) throw new NotFoundException('Produto não encontrado.');
          throw new InsufficientStock(current.id, current.name, current.stock);
        }
        await tx.saleItem.create({
          data: {
            saleId: id,
            productId: line.productId,
            quantity: line.quantity,
            unitPrice: product.unitPrice,
          },
        });
      }
      return tx.sale.findUniqueOrThrow({ where: { id }, include: receipt });
    });
  }
}
@ApiTags('Vendas')
@ApiSession()
@Controller('sales')
class SalesController {
  constructor(
    private service: Sales,
    private db: Db,
  ) {}
  @ApiOperation({
    summary: 'Confirmar venda ou recuperar o recibo do mesmo pedido',
    description:
      'O pedido inteiro é confirmado em uma transação. O mesmo requestId e os mesmos produtos e quantidades retornam o recibo original, inclusive em outra ordem.',
  })
  @ApiCreatedResponse({
    description: 'Confirmar venda ou recuperar o recibo do mesmo pedido.',
    type: Receipt,
  })
  @ApiBadRequestResponse({ description: 'Parâmetro, campo ou período inválido.', type: ApiProblem })
  @ApiNotFoundResponse({ description: 'Cadastro ou pedido não encontrado.', type: ApiProblem })
  @ApiExtraModels(ApiProblem, StockConflict)
  @ApiConflictResponse({
    description: 'Saldo insuficiente ou chave de pedido reutilizada com outros itens.',
    schema: {
      anyOf: [{ $ref: getSchemaPath(StockConflict) }, { $ref: getSchemaPath(ApiProblem) }],
    },
    examples: {
      esgotado: {
        summary: 'Última unidade já vendida',
        value: {
          statusCode: 409,
          message: 'Este produto não se encontra mais disponível.',
          code: 'INSUFFICIENT_STOCK',
          productId: 'f234abcd-2323-4444-8888-aabbccddeeff',
          productName: 'Cartão SD',
          available: 0,
        },
      },
      chave: {
        summary: 'Pedido diferente com a mesma chave',
        value: { statusCode: 409, message: 'Esta chave já identifica outro pedido.' },
      },
    },
  })
  @Post()
  checkout(@Body() input: SaleInput) {
    return this.service.checkout(input);
  }
  @ApiOperation({ summary: 'Consultar recibo pelo UUID do pedido' })
  @ApiParam({ name: 'id', format: 'uuid', type: String })
  @ApiOkResponse({ description: 'Consultar recibo pelo UUID do pedido.', type: Receipt })
  @ApiBadRequestResponse({ description: 'Parâmetro, campo ou período inválido.', type: ApiProblem })
  @ApiNotFoundResponse({ description: 'Cadastro ou pedido não encontrado.', type: ApiProblem })
  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.db.sale.findUniqueOrThrow({ where: { id }, include: receipt });
  }
}
@Module({ controllers: [ProductsController, SalesController], providers: [Sales] })
export class SalesModule {}
