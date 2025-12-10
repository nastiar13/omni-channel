import { Model } from 'mongoose';
import { IChannel, ChannelModel } from '../schema';

export class ChannelRepository {
    private model: Model<IChannel>;

    constructor() {
        this.model = ChannelModel;
    }

    async create(data: Partial<IChannel>): Promise<IChannel> {
        return this.model.create(data);
    }

    async findById(id: string): Promise<IChannel | null> {
        return this.model.findById(id);
    }

    async findByTenantId(tenantId: string): Promise<IChannel[]> {
        return this.model.find({ tenantId });
    }

    async findActiveByTenantId(tenantId: string): Promise<IChannel[]> {
        return this.model.find({ tenantId, isActive: true });
    }

    async findByName(name: string): Promise<IChannel | null> {
        return this.model.findOne({ name });
    }

    async update(id: string, data: Partial<IChannel>): Promise<IChannel | null> {
        return this.model.findByIdAndUpdate(id, data, { new: true });
    }

    async delete(id: string): Promise<void> {
        await this.model.findByIdAndDelete(id);
    }
    async findActiveByPhoneNumber(phoneNumber: string, excludeId?: string): Promise<IChannel | null> {
        const query: any = { phoneNumber, isActive: true };
        if (excludeId)
        {
            query._id = { $ne: excludeId };
        }
        return this.model.findOne(query);
    }
}
