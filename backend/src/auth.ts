import {
  Body,
  CanActivate,
  ConflictException,
  Controller,
  ExecutionContext,
  Get,
  HttpCode,
  HttpException,
  Injectable,
  Post,
  Req,
  Res,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Prisma } from '@prisma/client';
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { Request, Response } from 'express';
import { Db } from './db';
import { LoginInput, SetupInput } from './inputs';

const derive = promisify(scrypt);
const ttl = 12 * 60 * 60 * 1000;
const cookie = 'acervo_session';
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const cookieOptions = () => ({
  httpOnly: true,
  sameSite: 'strict' as const,
  secure: process.env.COOKIE_SECURE === 'true',
  path: '/',
});
export const Public = () => SetMetadata('public', true);
@Injectable()
export class Auth {
  constructor(private db: Db) {}
  async user(req: Request) {
    const value = req.cookies?.[cookie];
    if (typeof value !== 'string' || !/^[a-f0-9]{64}$/.test(value)) return null;
    const found = await this.db.session.findFirst({
      where: { token: digest(value), expiresAt: { gt: new Date() } },
      select: { operator: { select: { name: true } } },
    });
    return found?.operator ?? null;
  }
  async open(res: Response) {
    const value = randomBytes(32).toString('hex');
    await this.db.$transaction([
      this.db.session.deleteMany({ where: { expiresAt: { lte: new Date() } } }),
      this.db.session.create({
        data: { token: digest(value), operatorId: 1, expiresAt: new Date(Date.now() + ttl) },
      }),
    ]);
    res.cookie(cookie, value, { ...cookieOptions(), maxAge: ttl });
  }
}
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private auth: Auth,
    private reflector: Reflector,
  ) {}
  async canActivate(context: ExecutionContext) {
    if (this.reflector.get<boolean>('public', context.getHandler())) return true;
    if (!(await this.auth.user(context.switchToHttp().getRequest())))
      throw new UnauthorizedException('Entre novamente para continuar.');
    return true;
  }
}
@Controller('auth')
export class AuthController {
  private failures: number[] = [];
  constructor(
    private db: Db,
    private auth: Auth,
  ) {}
  @Public() @Get('session') async session(@Req() req: Request) {
    return { user: await this.auth.user(req), needsSetup: !(await this.db.operator.count()) };
  }
  @Public() @Post('setup') async setup(
    @Body() input: SetupInput,
    @Res({ passthrough: true }) res: Response,
  ) {
    const salt = randomBytes(16).toString('hex');
    const key = (await derive(input.password, salt, 64)) as Buffer;
    try {
      await this.db.operator.create({
        data: { id: 1, name: input.name, password: salt + '.' + key.toString('hex') },
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')
        throw new ConflictException('O operador já está cadastrado.');
      throw e;
    }
    await this.auth.open(res);
    return { name: input.name };
  }
  @Public() @Post('login') @HttpCode(200) async login(
    @Body() input: LoginInput,
    @Res({ passthrough: true }) res: Response,
  ) {
    this.failures = this.failures.filter((time) => time > Date.now() - 60000);
    if (this.failures.length >= 10)
      throw new HttpException('Muitas tentativas. Aguarde um minuto.', 429);
    const operator = await this.db.operator.findUnique({ where: { id: 1 } });
    if (!operator) throw new UnauthorizedException('Configure o primeiro acesso.');
    const [salt, expected] = operator.password.split('.');
    const key = (await derive(input.password, salt, 64)) as Buffer;
    if (!timingSafeEqual(key, Buffer.from(expected, 'hex'))) {
      this.failures.push(Date.now());
      throw new UnauthorizedException('Senha incorreta.');
    }
    await this.auth.open(res);
    return { name: operator.name };
  }
  @Post('logout') @HttpCode(204) async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.db.session.deleteMany({ where: { token: digest(req.cookies[cookie]) } });
    res.clearCookie(cookie, cookieOptions());
  }
}
