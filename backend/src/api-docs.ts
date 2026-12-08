import { applyDecorators, type INestApplication, type Type } from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiExtraModels,
  ApiOkResponse,
  ApiProperty,
  ApiUnauthorizedResponse,
  DocumentBuilder,
  getSchemaPath,
  SwaggerModule,
} from '@nestjs/swagger';
import { RentalStatus } from '@prisma/client';
import { CustomerInput, EquipmentInput, RentalInput } from './inputs';

export class ApiProblem {
  @ApiProperty({ type: 'integer', example: 400 }) statusCode!: number;
  @ApiProperty({ example: 'Confira os campos: quantity.' }) message!: string;
}
export class StockConflict extends ApiProblem {
  @ApiProperty({ enum: ['INSUFFICIENT_STOCK'] }) code!: string;
  @ApiProperty({ format: 'uuid' }) productId!: string;
  @ApiProperty({ example: 'Cartão SD' }) productName!: string;
  @ApiProperty({ type: 'integer', minimum: 0, example: 0 }) available!: number;
}
export class CustomerRecord extends CustomerInput {
  @ApiProperty({ format: 'uuid' }) id!: string;
}
export class EquipmentRecord extends EquipmentInput {
  @ApiProperty({ format: 'uuid' }) id!: string;
}
export class RentalRecord extends RentalInput {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: RentalStatus }) status!: RentalStatus;
  @ApiProperty({ type: 'integer', description: 'Diária contratada em centavos.' })
  rateAtRental!: number;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) pickedUpAt!: string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true }) returnedAt!: string | null;
  @ApiProperty() customer!: CustomerRecord;
  @ApiProperty() equipment!: EquipmentRecord;
}
export class Overview {
  @ApiProperty({ type: 'integer' }) equipment!: number;
  @ApiProperty({ type: 'integer' }) customers!: number;
  @ApiProperty({ type: 'integer' }) reserved!: number;
  @ApiProperty({ type: 'integer' }) out!: number;
  @ApiProperty({ type: 'integer' }) overdue!: number;
  @ApiProperty({ type: [RentalRecord], maxItems: 6 }) pickups!: RentalRecord[];
  @ApiProperty({ type: [RentalRecord], maxItems: 6 }) returns!: RentalRecord[];
}
export class ProductRecord {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() code!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ type: 'integer', minimum: 1, description: 'Preço por unidade, em centavos.' })
  unitPrice!: number;
  @ApiProperty({ type: 'integer', minimum: 0 }) stock!: number;
}
class SoldProduct {
  @ApiProperty() name!: string;
  @ApiProperty() code!: string;
}
class ReceiptItem {
  @ApiProperty({ format: 'uuid' }) saleId!: string;
  @ApiProperty({ format: 'uuid' }) productId!: string;
  @ApiProperty({ type: 'integer', minimum: 1 }) quantity!: number;
  @ApiProperty({ type: 'integer', description: 'Preço unitário no momento da venda, em centavos.' })
  unitPrice!: number;
  @ApiProperty() product!: SoldProduct;
}
export class Receipt {
  @ApiProperty({ format: 'uuid', description: 'Chave enviada em requestId.' }) id!: string;
  @ApiProperty({ format: 'date-time' }) createdAt!: string;
  @ApiProperty({ type: [ReceiptItem] }) items!: ReceiptItem[];
}
export class OperatorName {
  @ApiProperty() name!: string;
}
export class SessionState {
  @ApiProperty({
    type: 'object',
    nullable: true,
    properties: { name: { type: 'string' } },
    required: ['name'],
    selfRequired: true,
  })
  user!: { name: string } | null;
  @ApiProperty() needsSetup!: boolean;
}

export function ApiSession() {
  return applyDecorators(
    ApiCookieAuth('operator'),
    ApiUnauthorizedResponse({
      description: 'Sessão ausente, expirada ou revogada.',
      type: ApiProblem,
    }),
  );
}
export function ApiPage(model: Type) {
  return applyDecorators(
    ApiExtraModels(model),
    ApiOkResponse({
      description: 'Resultados paginados.',
      schema: {
        type: 'object',
        required: ['items', 'total', 'page', 'size'],
        properties: {
          items: { type: 'array', items: { $ref: getSchemaPath(model) } },
          total: { type: 'integer', minimum: 0 },
          page: { type: 'integer', minimum: 1 },
          size: { type: 'integer', minimum: 1, maximum: 100 },
        },
      },
    }),
  );
}
export function setupApiDocs(app: INestApplication) {
  const config = new DocumentBuilder()
    .setTitle('Acervo · API da locadora')
    .setVersion('1.0.0')
    .setDescription(
      'Locação de equipamentos e venda de consumíveis no balcão. Para experimentar as operações, entre no Acervo neste navegador ou execute o login abaixo. O navegador envia o cookie de sessão HttpOnly nas chamadas da mesma origem. Valores monetários são expressos em centavos e datas incluem o fuso horário.',
    )
    .addCookieAuth('acervo_session', { type: 'apiKey', in: 'cookie' }, 'operator')
    .build();
  SwaggerModule.setup('api/docs', app, () => SwaggerModule.createDocument(app, config), {
    jsonDocumentUrl: 'api/openapi.json',
    raw: ['json'],
    customSiteTitle: 'Acervo · Documentação da API',
    swaggerOptions: { validatorUrl: null },
  });
}
