import {
  Injectable,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';

@Injectable()
export class InternalAuthGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    const inboundKey = request.headers['x-internal-api-key'];
    const expectedKey = process.env['INTERNAL_API_KEY'];

    if (!expectedKey) {
      throw new UnauthorizedException('Internal service authentication secret is not configured on the server');
    }

    if (inboundKey !== expectedKey) {
      throw new UnauthorizedException('Invalid internal API key');
    }

    return true;
  }
}
