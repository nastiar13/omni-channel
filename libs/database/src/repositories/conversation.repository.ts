import { Model } from 'mongoose';
import { IConversation, ConversationModel } from '../schema';

export class ConversationRepository {
    private model: Model<IConversation>;

    constructor() {
        this.model = ConversationModel;
    }

    async create(data: Partial<IConversation>): Promise<IConversation> {
        return this.model.create(data);
    }

    async findById(id: string): Promise<IConversation | null> {
        return this.model.findById(id);
    }

    async findByExternalId(channelId: string, externalId: string): Promise<IConversation | null> {
        return this.model.findOne({ channelId, externalId });
    }

    async findByContactId(channelId: string, contactId: string): Promise<IConversation | null> {
        return this.model.findOne({ channelId, contactId });
    }

    async findAllByContactId(contactId: string): Promise<IConversation[]> {
        return this.model.find({ contactId });
    }

    async findByTenantId(tenantId: string): Promise<IConversation[]> {
        return this.model.find({ tenantId }).sort({ lastMessageAt: -1 });
    }

    async updateStatus(id: string, status: 'active' | 'closed' | 'human_handoff'): Promise<IConversation | null> {
        return this.model.findByIdAndUpdate(id, { status }, { new: true });
    }

    async update(id: string, data: Partial<IConversation>): Promise<IConversation | null> {
        return this.model.findByIdAndUpdate(id, data, { new: true });
    }
}
