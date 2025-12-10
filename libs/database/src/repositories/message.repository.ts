import mongoose, { Model } from 'mongoose';
import { IMessage, MessageModel } from '../schema';

export class MessageRepository {
    private model: Model<IMessage>;

    constructor() {
        this.model = MessageModel;
    }

    async create(data: Partial<IMessage>): Promise<IMessage> {
        return this.model.create(data);
    }

    async update(id: string, data: Partial<IMessage>): Promise<IMessage | null> {
        return this.model.findByIdAndUpdate(id, data, { new: true });
    }

    async findByConversationId(conversationId: string, limit: number = 50): Promise<IMessage[]> {
        return this.model.find({ conversationId }).sort({ createdAt: 1 }).limit(limit);
    }

    async findByConversationIds(conversationIds: string[], limit: number = 100): Promise<IMessage[]> {
        if (!conversationIds.length) return [];

        const ids = conversationIds.map(id => new mongoose.Types.ObjectId(id));

        return this.model.aggregate([
            {
                $match: {
                    conversationId: { $in: ids }
                }
            },
            { $sort: { createdAt: 1 } },
            {
                $group: {
                    _id: { $ifNull: ["$externalId", "$_id"] },
                    doc: { $first: "$$ROOT" }
                }
            },
            { $replaceRoot: { newRoot: "$doc" } },
            { $sort: { createdAt: 1 } },
            { $limit: limit }
        ]);
    }

    async findByTenantId(tenantId: string, limit: number = 100): Promise<IMessage[]> {
        return this.model.find({ tenantId }).sort({ createdAt: -1 }).limit(limit);
    }

    async findByExternalId(externalId: string): Promise<IMessage | null> {
        return this.model.findOne({ externalId });
    }
}
