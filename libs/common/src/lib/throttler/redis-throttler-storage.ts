import { Injectable } from '@nestjs/common';
import { ThrottlerStorage } from '@nestjs/throttler';
import Redis from 'ioredis';

export interface ThrottlerStorageRecord {
  totalHits: number;
  timeToExpire: number;
  isBlocked: boolean;
  timeToBlockExpire: number;
}

@Injectable()
export class RedisThrottlerStorage implements ThrottlerStorage {
  private readonly redis: Redis;

  constructor(redisUrl: string) {
    this.redis = new Redis(redisUrl, {
      maxRetriesPerRequest: null,
    });
  }

  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string
  ): Promise<ThrottlerStorageRecord> {
    const redisKey = `throttler:${key}`;
    const ttlSeconds = Math.max(1, Math.ceil(ttl));

    const multi = this.redis.multi();
    multi.incr(redisKey);
    multi.ttl(redisKey);
    
    const results = await multi.exec();
    
    let totalHits = 1;
    let timeToExpire = ttlSeconds;

    if (results) {
      totalHits = Number(results[0][1] || 1);
      timeToExpire = Number(results[1][1] || ttlSeconds);
    }

    if (timeToExpire < 0) {
      await this.redis.expire(redisKey, ttlSeconds);
      timeToExpire = ttlSeconds;
    }

    const isBlocked = totalHits > limit;
    const timeToBlockExpire = isBlocked ? blockDuration : 0;

    return {
      totalHits,
      timeToExpire,
      isBlocked,
      timeToBlockExpire,
    };
  }
}
