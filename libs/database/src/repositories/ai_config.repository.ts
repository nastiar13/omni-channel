import { AIConfigModel, IAIConfig } from '../schema';

export class AIConfigRepository {
    async findAll(tenantId: string): Promise<IAIConfig[]> {
        return AIConfigModel.find({ tenantId }).sort({ updatedAt: -1 });
    }

    async findById(id: string): Promise<IAIConfig | null> {
        return AIConfigModel.findById(id);
    }

    async findByTenantId(tenantId: string): Promise<IAIConfig | null> {
        // Fallback for legacy calls or default model
        return AIConfigModel.findOne({ tenantId });
    }

    async create(tenantId: string, data: Partial<IAIConfig>): Promise<IAIConfig> {
        return AIConfigModel.create({ ...data, tenantId });
    }

    async update(id: string, data: Partial<IAIConfig>): Promise<IAIConfig | null> {
        return AIConfigModel.findByIdAndUpdate(
            id,
            { $set: { ...data, updatedAt: new Date() } },
            { new: true }
        );
    }

    async delete(id: string): Promise<void> {
        await AIConfigModel.findByIdAndDelete(id);
    }

    // Deprecated: keeping for backward compatibility if needed, but prefer create/update
    async createOrUpdate(tenantId: string, data: Partial<IAIConfig>): Promise<IAIConfig> {
        if (data['_id'])
        {
            return this.update(data['_id'], data) as Promise<IAIConfig>;
        }
        return this.create(tenantId, data);
    }
}
