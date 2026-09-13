import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from './prisma.service';
import { CommonLogger } from '@engage-backend/common';
import { ProfileEventPropertiesDto } from '@engage-backend/dto';

export interface ProfileUpsertPayload {
  tenantId: string;
  userId: string;
  eventName: string;
  properties?: ProfileEventPropertiesDto;
  requestId?: string;
  timestamp?: string;
}

@Injectable()
export class ProfileUpsertService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly logger: CommonLogger,
  ) { }

  async upsertFromEvent(payload: ProfileUpsertPayload) {
    const { tenantId, userId, properties = {} } = payload;

    this.logger.customLog(
      'info',
      'profile-service',
      'ProfileUpsertService.upsertFromEvent',
      `Upserting profile for user: ${userId} (${payload.eventName})`,
      { tenantId, userId, eventName: payload.eventName }
    );

    return this.prisma.$transaction(async (tx: any) => {
      // 1. Transactional advisory lock on tenantId:userId hash to prevent concurrent race conditions
      // await tx.$queryRawUnsafe(
      //   'SELECT pg_advisory_xact_lock(hashtext($1 || \':\' || $2))',
      //   tenantId,
      //   userId
      // );

      // 2. Select with row lock FOR UPDATE
      const existingRows: any = await tx.$queryRawUnsafe(
        'SELECT id, external_user_id, email, name, phone, plan, attributes FROM profiles WHERE tenant_id = $1::uuid AND external_user_id = $2 FOR UPDATE',
        tenantId,
        userId
      );

      let profileId: string;
      let isNewProfile = false;

      const email = properties.email ?? null;
      const name = properties.name ?? null;
      const phone = properties.phone ?? null;
      const plan = properties.plan ?? null;

      if (!existingRows || existingRows.length === 0) {
        // INSERT new profile
        isNewProfile = true;
        const initialAttributes = properties.attributes ? JSON.stringify(properties.attributes) : '{}';

        const inserted: any = await tx.$queryRawUnsafe(
          `INSERT INTO profiles (tenant_id, external_user_id, email, name, phone, plan, attributes, created_at, updated_at)
           VALUES ($1::uuid, $2, $3, $4, $5, $6, $7::jsonb, NOW(), NOW())
           RETURNING id`,
          tenantId,
          userId,
          email,
          name,
          phone,
          plan,
          initialAttributes
        );

        profileId = inserted[0]?.id;

        // Auto-create default consent records for genuinely new profiles
        const rawChannels = this.configService.get<string>('DEFAULT_CONSENT_CHANNELS') || 'email,push';
        const defaultChannels = rawChannels
          .split(',')
          .map((c) => c.trim())
          .filter(Boolean);
        const defaultStatus = this.configService.get<string>('DEFAULT_CONSENT_STATUS') || 'opted_in';

        for (const channel of defaultChannels) {
          try {
            await tx.$queryRawUnsafe(
              `INSERT INTO consent (tenant_id, user_id, channel, status, updated_reason, created_at, updated_at)
               VALUES ($1::uuid, $2::uuid, $3, $4, 'default on profile creation', NOW(), NOW())
               ON CONFLICT (tenant_id, user_id, channel) DO NOTHING`,
              tenantId,
              profileId,
              channel,
              defaultStatus
            );
          } catch (consentErr: any) {
            this.logger.customLog(
              'warn',
              'profile-service',
              'ProfileUpsertService.upsertFromEvent',
              `Failed or conflicting consent initialization for channel ${channel}: ${consentErr.message}`,
              { tenantId, userId, channel }
            );
          }
        }
      } else {
        // UPDATE existing profile: COALESCE provided values and merge attributes JSONB
        isNewProfile = false;
        profileId = existingRows[0].id;
        const newAttributesJson = properties.attributes ? JSON.stringify(properties.attributes) : '{}';

        await tx.$queryRawUnsafe(
          `UPDATE profiles
           SET
             email = COALESCE($1, email),
             name = COALESCE($2, name),
             phone = COALESCE($3, phone),
             plan = COALESCE($4, plan),
             attributes = COALESCE(attributes, '{}'::jsonb) || $5::jsonb,
             updated_at = NOW()
           WHERE id = $6::uuid`,
          email,
          name,
          phone,
          plan,
          newAttributesJson,
          profileId
        );
      }

      let profile = await tx.profile.findUnique({
        where: { id: profileId },
      });

      if (!profile) {
        profile = await tx.profile.findFirst({
          where: { tenantId, externalUserId: userId },
        });
      }

      return {
        profile: {
          ...profile,
          attributes: profile?.attributes || {},
        },
        isNewProfile,
      };
    });
  }
}
