import { Injectable, ConflictException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from './prisma.service';
import { CommonLogger } from '@engage-backend/common';
import { RegisterDto, LoginDto, RefreshDto } from '@engage-backend/dto';
import * as bcrypt from 'bcrypt';
import { createHash, randomBytes } from 'crypto';

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly logger: CommonLogger,
  ) {}

  async register(dto: RegisterDto) {
    const serviceName = this.configService.get<string>('SERVICE_NAME') || 'gateway-service';
    this.logger.customLog(
      'info',
      serviceName,
      'AuthService.register',
      `Registration attempt for email: ${dto.email}`
    );

    const existing = await this.prisma.account.findUnique({
      where: { email: dto.email },
    });
    if (existing) {
      throw new ConflictException('Email already registered');
    }

    const rounds = this.configService.get<number>('PASSWORD_HASH_ROUNDS') || 12;
    const passwordHash = await bcrypt.hash(dto.password, rounds);

    try {
      const result = await this.prisma.$transaction(async (tx) => {
        const tenant = await tx.tenant.create({
          data: {
            name: dto.tenantName,
            status: 'active',
          },
        });

        const account = await tx.account.create({
          data: {
            tenantId: tenant.id,
            email: dto.email,
            passwordHash,
            role: 'admin',
            status: 'active',
          },
        });

        return { tenant, account };
      });

      return this.generateTokens(result.account.id, result.tenant.id, result.account.role);
    } catch (err: any) {
      this.logger.customLog(
        'error',
        serviceName,
        'AuthService.register',
        `Transaction failed: ${err.message}`
      );
      throw err;
    }
  }

  async login(dto: LoginDto) {
    const serviceName = this.configService.get<string>('SERVICE_NAME') || 'gateway-service';
    this.logger.customLog(
      'info',
      serviceName,
      'AuthService.login',
      `Login attempt for email: ${dto.email}`
    );

    const account = await this.prisma.account.findUnique({
      where: { email: dto.email },
    });

    const dummyHash = '$2b$12$N9qo8uLOoGCuY73y3G7NFO2LKuZp4f6tU9gCpeDJK8Dq2D3f9vQ8O';
    const hashToCompare = account ? account.passwordHash : dummyHash;
    const isPasswordValid = await bcrypt.compare(dto.password, hashToCompare);

    if (!account || !isPasswordValid) {
      throw new UnauthorizedException('Invalid email or password');
    }

    if (account.status !== 'active') {
      throw new UnauthorizedException('Account is disabled');
    }

    return this.generateTokens(account.id, account.tenantId, account.role);
  }

  async refresh(dto: RefreshDto) {
    const serviceName = this.configService.get<string>('SERVICE_NAME') || 'gateway-service';
    this.logger.customLog(
      'info',
      serviceName,
      'AuthService.refresh',
      'Token refresh attempt'
    );

    const tokenHash = createHash('sha256').update(dto.refreshToken).digest('hex');

    const storedToken = await this.prisma.refreshToken.findFirst({
      where: { tokenHash, revoked: false },
      include: { account: true },
    });

    if (!storedToken) {
      throw new UnauthorizedException('Invalid or revoked refresh token');
    }

    if (storedToken.expiresAt < new Date()) {
      throw new UnauthorizedException('Expired refresh token');
    }

    if (storedToken.account.status !== 'active') {
      throw new UnauthorizedException('Associated account is inactive');
    }

    const accountId = storedToken.accountId;
    const tenantId = storedToken.account.tenantId;
    const role = storedToken.account.role;

    return this.prisma.$transaction(async (tx) => {
      await tx.refreshToken.update({
        where: { id: storedToken.id },
        data: { revoked: true },
      });

      const newTokens = await this.generateTokensTx(tx, accountId, tenantId, role);
      return newTokens;
    });
  }

  async logout(accountId: string) {
    const serviceName = this.configService.get<string>('SERVICE_NAME') || 'gateway-service';
    this.logger.customLog(
      'info',
      serviceName,
      'AuthService.logout',
      `Logging out account: ${accountId}`
    );

    await this.prisma.refreshToken.updateMany({
      where: { accountId, revoked: false },
      data: { revoked: true },
    });

    return { success: true };
  }

  private async generateTokens(accountId: string, tenantId: string, role: string) {
    return this.prisma.$transaction(async (tx) => {
      return this.generateTokensTx(tx, accountId, tenantId, role);
    });
  }

  private async generateTokensTx(tx: any, accountId: string, tenantId: string, role: string) {
    const accessSecret = this.configService.get<string>('JWT_ACCESS_SECRET');
    const accessExpiry = this.configService.get<string>('JWT_ACCESS_EXPIRY') || '15m';
    
    const accessToken = await this.jwtService.signAsync(
      { tenantId, accountId, role },
      { secret: accessSecret, expiresIn: accessExpiry as any }
    );

    const rawRefreshToken = randomBytes(32).toString('hex');
    const tokenHash = createHash('sha256').update(rawRefreshToken).digest('hex');

    const refreshExpiryStr = this.configService.get<string>('JWT_REFRESH_EXPIRY') || '7d';
    const expiresAt = this.calculateExpiryDate(refreshExpiryStr);

    await tx.refreshToken.create({
      data: {
        accountId,
        tokenHash,
        expiresAt,
        revoked: false,
      },
    });

    return {
      accessToken,
      refreshToken: rawRefreshToken,
    };
  }

  private calculateExpiryDate(expiryStr: string): Date {
    const now = new Date();
    const match = expiryStr.match(/^(\d+)([smhd])$/);
    if (!match) {
      now.setDate(now.getDate() + 7);
      return now;
    }

    const value = parseInt(match[1]);
    const unit = match[2];

    switch (unit) {
      case 's':
        now.setSeconds(now.getSeconds() + value);
        break;
      case 'm':
        now.setMinutes(now.getMinutes() + value);
        break;
      case 'h':
        now.setHours(now.getHours() + value);
        break;
      case 'd':
        now.setDate(now.getDate() + value);
        break;
    }
    return now;
  }
}
