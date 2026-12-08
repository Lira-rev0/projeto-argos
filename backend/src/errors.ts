import {
  ArgumentsHost,
  Catch,
  ConflictException,
  ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Response } from 'express';
export class InsufficientStock extends ConflictException {
  constructor(
    readonly productId: string,
    readonly productName: string,
    readonly available: number,
  ) {
    super(
      available === 0
        ? 'Este produto não se encontra mais disponível.'
        : 'A quantidade solicitada não está disponível.',
    );
  }
}
@Catch()
export class Errors implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    let status = 500,
      message = 'Não foi possível concluir a operação.';
    if (error instanceof HttpException) {
      status = error.getStatus();
      message = error.message;
    } else if (error instanceof Error && /rental_no_overlap|23P01/.test(error.message)) {
      status = 409;
      message = 'Este equipamento já tem uma reserva nesse período.';
    } else if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2002') {
        status = 409;
        message =
          error.meta?.modelName === 'Rental'
            ? 'O equipamento ainda aguarda uma devolução.'
            : 'Este código ou e-mail já está cadastrado.';
      } else if (error.code === 'P2003') {
        status = 409;
        message = 'O cadastro está vinculado a uma reserva.';
      } else if (error.code === 'P2025') {
        status = 404;
        message = 'Registro não encontrado.';
      }
    }
    if (status === 500) Logger.error(error instanceof Error ? error.name : 'Erro interno', 'API');
    host
      .switchToHttp()
      .getResponse<Response>()
      .status(status)
      .json({
        statusCode: status,
        message,
        ...(error instanceof InsufficientStock
          ? {
              code: 'INSUFFICIENT_STOCK',
              productId: error.productId,
              productName: error.productName,
              available: error.available,
            }
          : {}),
      });
  }
}
