import { AIConfigRepository } from '@libs/database';

export class AIConfigService {
    private aiConfigRepo: AIConfigRepository;

    constructor() {
        this.aiConfigRepo = new AIConfigRepository();
    }

    async getAll(tenantId: string) {
        return this.aiConfigRepo.findAll(tenantId);
    }

    async getConfig(tenantId: string) {
        return this.aiConfigRepo.findByTenantId(tenantId);
    }

    async getById(id: string) {
        return this.aiConfigRepo.findById(id);
    }

    async create(tenantId: string, data: { name: string; description?: string; persona: string; knowledgeBase: string; apiKey?: string; modelName?: string }) {
        return this.aiConfigRepo.create(tenantId, data);
    }

    async update(id: string, data: { name?: string; description?: string; persona?: string; knowledgeBase?: string; apiKey?: string; modelName?: string }) {
        return this.aiConfigRepo.update(id, data);
    }

    async delete(id: string) {
        return this.aiConfigRepo.delete(id);
    }
}
