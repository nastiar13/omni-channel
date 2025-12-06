import { Queue } from 'bullmq';
import { REDIS_CONFIG } from './redis.config';

export class QueueService {
    private queues: Map<string, Queue> = new Map();

    getQueue(name: string): Queue {
        if (!this.queues.has(name))
        {
            const queue = new Queue(name, { connection: REDIS_CONFIG });
            this.queues.set(name, queue);
        }
        return this.queues.get(name)!;
    }

    async addJob(queueName: string, jobName: string, data: any, opts?: any) {
        const queue = this.getQueue(queueName);
        return queue.add(jobName, data, opts);
    }

    async close() {
        for (const queue of this.queues.values())
        {
            await queue.close();
        }
    }
}
