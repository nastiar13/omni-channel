import Redis from 'ioredis';
import { REDIS_CONFIG } from './redis.config';

export class RedisService {
    private client: Redis;

    constructor() {
        const config = REDIS_CONFIG as any;
        this.client = new Redis({
            host: config.host,
            port: config.port,
            password: config.password,
        });
    }

    async get(key: string): Promise<string | null> {
        return this.client.get(key);
    }

    async set(key: string, value: string, ttlSeconds?: number): Promise<void> {
        if (ttlSeconds)
        {
            await this.client.set(key, value, 'EX', ttlSeconds);
        } else
        {
            await this.client.set(key, value);
        }
    }

    async del(key: string): Promise<void> {
        await this.client.del(key);
    }

    async close() {
        await this.client.quit();
    }
}
