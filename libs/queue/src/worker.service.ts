import { Worker, Job } from 'bullmq';
import { REDIS_CONFIG } from './redis.config';

export abstract class WorkerService {
    private worker: Worker | null = null;

    constructor(private queueName: string) { }

    abstract process(job: Job): Promise<any>;

    start() {
        if (this.worker) return;

        this.worker = new Worker(
            this.queueName,
            async (job) => {
                try
                {
                    return await this.process(job);
                } catch (error)
                {
                    console.error(`Job ${job.id} failed in queue ${this.queueName}:`, error);
                    throw error;
                }
            },
            { connection: REDIS_CONFIG }
        );

        this.worker.on('completed', (job) => {
            console.log(`Job ${job.id} completed in queue ${this.queueName}`);
        });

        this.worker.on('failed', (job, err) => {
            console.error(`Job ${job?.id} failed in queue ${this.queueName}: ${err.message}`);
        });
    }

    async close() {
        if (this.worker)
        {
            await this.worker.close();
            this.worker = null;
        }
    }
}
