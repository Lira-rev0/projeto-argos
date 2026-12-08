import 'reflect-metadata';
import {
  BadRequestException,
  Controller,
  Get,
  Global,
  Module,
  ValidationPipe,
} from '@nestjs/common';
import { APP_GUARD, NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import express, { Request, Response, NextFunction } from 'express';
import cookieParser from 'cookie-parser';
import { resolve } from 'node:path';
import { Auth, AuthController, Public, SessionGuard } from './auth';
import { CustomersController, EquipmentController } from './catalog';
import { Db } from './db';
import { SalesModule } from './sales';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { setupApiDocs } from './api-docs';
import { Errors } from './errors';
import { Rentals, RentalsController, OverviewController } from './rentals';

@ApiTags('Saúde')
@Controller('health')
class Health {
  constructor(private db: Db) {}
  @ApiOperation({ summary: 'Verificar a aplicação e a conexão com PostgreSQL' })
  @ApiOkResponse({
    schema: {
      type: 'object',
      required: ['status'],
      properties: { status: { type: 'string', enum: ['ok'] } },
    },
  })
  @Public()
  @Get()
  async ready() {
    await this.db.$queryRaw`SELECT 1`;
    return { status: 'ok' };
  }
}
@Global()
@Module({ providers: [Db], exports: [Db] })
class PersistenceModule {}
@Module({
  controllers: [AuthController],
  providers: [Auth, { provide: APP_GUARD, useClass: SessionGuard }],
})
class AuthModule {}
@Module({ controllers: [CustomersController, EquipmentController] })
class CatalogModule {}
@Module({ controllers: [RentalsController, OverviewController], providers: [Rentals] })
class RentalsModule {}
@Module({
  imports: [PersistenceModule, AuthModule, CatalogModule, RentalsModule, SalesModule],
  controllers: [Health],
})
class AppModule {}
export async function createApp(quiet = false) {
  const app = await NestFactory.create<NestExpressApplication>(
    AppModule,
    quiet ? { logger: false } : {},
  );
  app.disable('x-powered-by');
  app.use(cookieParser());
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (
      !['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
      req.headers['sec-fetch-site'] === 'cross-site'
    ) {
      res.status(403).json({ message: 'Origem não permitida.' });
      return;
    }
    next();
  });
  app.setGlobalPrefix('api');
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
      exceptionFactory: (errors) =>
        new BadRequestException(
          'Confira os campos: ' + errors.map((e) => e.property).join(', ') + '.',
        ),
    }),
  );
  app.useGlobalFilters(new Errors());
  setupApiDocs(app);
  app.use(express.static(resolve(__dirname, '../../frontend/dist')));
  app.enableShutdownHooks();
  return app;
}
