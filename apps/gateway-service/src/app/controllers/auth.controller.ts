import { Controller, Post, Body, UnauthorizedException } from '@nestjs/common';
import { AuthService } from '../auth.service';
import { RegisterDto, LoginDto, RefreshDto } from '@engage-backend/dto';
import { RequestContextStore } from '@engage-backend/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';

@ApiTags('Auth')
@Controller('engage/auth/v1')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly contextStore: RequestContextStore,
  ) {}

  @Post('register')
  @ApiOperation({ summary: 'Register tenant account', description: 'Creates a new tenant and an administrative account in a single atomic transaction.' })
  async register(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

  @Post('login')
  @ApiOperation({ summary: 'Login account', description: 'Authenticates credentials using timing-comparable security comparisons.' })
  async login(@Body() dto: LoginDto) {
    return this.authService.login(dto);
  }

  @Post('refresh')
  @ApiOperation({ summary: 'Rotate refresh token', description: 'Rotates active refresh token and returns a new JWT access/refresh token pair.' })
  async refresh(@Body() dto: RefreshDto) {
    return this.authService.refresh(dto);
  }

  @Post('logout')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Logout', description: 'Revokes all active refresh tokens associated with the account.' })
  async logout() {
    const accountId = this.contextStore.getAccountId();
    if (!accountId) {
      throw new UnauthorizedException('Missing active account session');
    }
    return this.authService.logout(accountId);
  }
}
