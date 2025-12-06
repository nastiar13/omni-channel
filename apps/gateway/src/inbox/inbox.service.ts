import { ConversationRepository, MessageRepository, ChannelRepository, ContactRepository } from '@libs/database';
import { QueueService } from '@libs/queue';
import { UnifiedMessage, MessageDirection, MessageType } from '@libs/core';
import { WahaAdapter } from '../../../connectors/waha/src/waha.adapter';
import axios from 'axios';

export class InboxService {
    private conversationRepo: ConversationRepository;
    private messageRepo: MessageRepository;
    private channelRepo: ChannelRepository;
    private contactRepo: ContactRepository;
    private wahaAdapter: WahaAdapter;

    constructor() {
        this.conversationRepo = new ConversationRepository();
        this.messageRepo = new MessageRepository();
        this.channelRepo = new ChannelRepository();
        this.contactRepo = new ContactRepository();
        this.wahaAdapter = new WahaAdapter();
    }

    async handleIncomingMessage(message: UnifiedMessage) {
        // Normalize phone number (remove @c.us or @s.whatsapp.net)
        const rawSenderId = message.sender.id;
        const contactPhone = rawSenderId.split('@')[0];

        // 1. Find or Create Contact
        let contact = await this.contactRepo.findByPhone(message.tenantId, contactPhone);
        if (!contact)
        {
            contact = await this.contactRepo.create({
                tenantId: message.tenantId as any,
                name: message.sender.name || contactPhone, // Fallback to phone if name is missing
                phone: contactPhone,
                metadata: { avatar: message.sender.avatarUrl }
            });
        }

        // 2. Find or Create Conversation
        // We use the raw conversationId (which might be the same as senderId for DM) 
        // but we should probably store a normalized version or ensure consistency.
        // For now, let's keep externalId as is from the channel, but ensure contact linking is correct.
        // UPDATE: We normalize externalId to avoid duplicates (e.g. @c.us vs @s.whatsapp.net)
        const normalizedConversationId = message.conversationId.split('@')[0];

        // Try to find by Contact ID first (more reliable if contact already exists)
        let conversation = await this.conversationRepo.findByContactId(message.channelId, contact._id.toString());

        if (!conversation)
        {
            // Fallback to external ID if not found by contact (though contact was just found/created)
            conversation = await this.conversationRepo.findByExternalId(message.channelId, normalizedConversationId);
        }

        if (!conversation)
        {
            conversation = await this.conversationRepo.create({
                tenantId: message.tenantId as any,
                channelId: message.channelId as any,
                externalId: normalizedConversationId,
                contactId: contact._id as any,
                contact: {
                    id: contact._id.toString(),
                    name: contact.name,
                    avatar: message.sender.avatarUrl
                },
                lastMessage: message.content.text || 'Media',
                lastMessageAt: message.timestamp,
                unreadCount: 1,
                status: 'active'
            });
        } else
        {
            await this.conversationRepo.update(conversation._id.toString(), {
                lastMessage: message.content.text || 'Media',
                lastMessageAt: message.timestamp,
                unreadCount: (conversation.unreadCount || 0) + 1,
                contactId: contact._id as any, // Ensure linked
                contact: {
                    id: contact._id.toString(),
                    name: contact.name,
                    avatar: message.sender.avatarUrl
                }
            });
        }

        // 3. Create Message
        await this.messageRepo.create({
            tenantId: message.tenantId as any,
            conversationId: conversation._id as any,
            externalId: message.externalId,
            direction: message.direction,
            type: message.type,
            content: message.content,
            sender: {
                id: contactPhone, // Use normalized ID for sender
                name: message.sender.name || contact.name,
                avatar: message.sender.avatarUrl
            },
            createdAt: message.timestamp,
            status: 'delivered',
            rawPayload: message.rawPayload
        });
    }

    async saveOutgoingMessage(message: UnifiedMessage) {
        // 1. Find Conversation (Should exist)
        // Normalize externalId to match how we store it (remove suffix)
        const normalizedConversationId = message.conversationId.split('@')[0];
        let conversation = await this.conversationRepo.findByExternalId(message.channelId, normalizedConversationId);

        if (!conversation)
        {
            console.error('Conversation not found for outgoing message', message);
            return;
        }

        // 2. Create Message
        await this.messageRepo.create({
            tenantId: message.tenantId as any,
            conversationId: conversation._id as any,
            externalId: message.externalId,
            direction: message.direction,
            type: message.type,
            content: message.content,
            sender: {
                id: message.sender.id,
                name: message.sender.name,
                avatar: message.sender.avatarUrl
            },
            createdAt: message.timestamp,
            status: 'sent',
            rawPayload: message.rawPayload
        });

        // 3. Update Conversation (No unread count increment)
        await this.conversationRepo.update(conversation._id.toString(), {
            lastMessage: message.content.text || 'Media',
            lastMessageAt: message.timestamp
        });
    }

    async getConversations(tenantId: string) {
        const conversations = await this.conversationRepo.findByTenantId(tenantId);
        // Enrich with channel info if needed, but for now return as is
        // We might want to populate channel details
        return conversations;
    }

    async getMessages(conversationId: string) {
        return this.messageRepo.findByConversationId(conversationId);
    }

    async getChatHistory(channelId: string, externalConversationId: string, limit: number = 20) {
        const conversation = await this.conversationRepo.findByExternalId(channelId, externalConversationId);
        if (!conversation) return [];

        const messages = await this.messageRepo.findByConversationId(conversation._id.toString());
        // Assuming messages are returned in order, take the last N
        return messages.slice(-limit);
    }

    async sendMessage(conversationId: string, text: string, tenantId: string) {
        const conversation = await this.conversationRepo.findById(conversationId);
        if (!conversation) throw new Error('Conversation not found');

        const channel = await this.channelRepo.findById(conversation.channelId.toString());
        if (!channel) throw new Error('Channel not found');

        // Create Outgoing Message object
        const message: UnifiedMessage = {
            tenantId: tenantId,
            channelId: channel._id.toString(),
            channelType: channel.type,
            conversationId: conversation.externalId,
            externalId: 'outgoing_' + Date.now(),
            direction: MessageDirection.OUTGOING,
            type: MessageType.TEXT,
            content: { text },
            sender: { id: 'me', name: 'Me' },
            timestamp: new Date(),
            rawPayload: {}
        };

        // Save to DB
        await this.messageRepo.create({
            tenantId: tenantId as any,
            conversationId: conversationId as any,
            externalId: message.externalId,
            direction: MessageDirection.OUTGOING,
            type: MessageType.TEXT,
            content: { text },
            sender: { id: 'me', name: 'Me' },
            createdAt: new Date(),
            status: 'sent',
            rawPayload: {}
        });

        // Update Conversation
        await this.conversationRepo.update(conversationId, {
            lastMessage: text,
            lastMessageAt: new Date()
        });

        // Send via WAHA
        const adapterConfig = {
            config: {
                baseUrl: process.env.WAHA_URL || 'http://localhost:3000',
                session: channel.name
            },
            tenantId: tenantId
        };

        await this.wahaAdapter.sendInstantMessage(message, adapterConfig);

        return message;
    }

    async syncConversations(channelId: string, tenantId: string) {
        const channel = await this.channelRepo.findById(channelId);
        if (!channel) throw new Error('Channel not found');

        const adapterConfig = {
            config: {
                baseUrl: process.env.WAHA_URL || 'http://localhost:3000',
                session: channel.name
            },
            tenantId: tenantId
        };

        // Offload to queue
        const queueService = new QueueService(); // In a real app, this should be injected
        await queueService.addJob('sync-conversations', 'sync', {
            channelId,
            tenantId,
            adapterConfig
        });

        console.log(`Queued sync job for channel ${channelId}`);
        return { status: 'queued' };
    }
}
