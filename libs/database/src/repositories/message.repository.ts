import { Model } from 'mongoose';
import { IMessage, MessageModel } from '../schema';

export class MessageRepository {
    private model: Model<IMessage>;

    constructor() {
        this.model = MessageModel;
    }

    async create(data: Partial<IMessage>): Promise<IMessage> {
        return this.model.create(data);
    }

    async findByConversationId(conversationId: string, limit: number = 50): Promise<IMessage[]> {
        return this.model.find({ conversationId }).sort({ createdAt: 1 }).limit(limit);
    }

    async findByTenantId(tenantId: string, limit: number = 100): Promise<IMessage[]> {
        return this.model.find({ tenantId }).sort({ createdAt: -1 }).limit(limit);
    }

    async findByExternalId(externalId: string): Promise<IMessage | null> {
        return this.model.findOne({ externalId });
    }
}
