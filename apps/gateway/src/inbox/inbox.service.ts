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
        // Check if message already exists (deduplication)
        const existingMessage = await this.messageRepo.findByExternalId(message.externalId);
        if (!existingMessage)
        {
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
        const existingMessage = await this.messageRepo.findByExternalId(message.externalId);
        if (!existingMessage)
        {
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
        }

        // 3. Update Conversation (No unread count increment)
        await this.conversationRepo.update(conversation._id.toString(), {
            lastMessage: message.content.text || 'Media',
            lastMessageAt: message.timestamp
        });
    }

    async getConversations(tenantId: string) {
        const conversations = await this.conversationRepo.findByTenantId(tenantId);
        const channels = await this.channelRepo.findByTenantId(tenantId);
        const activeChannelIds = new Set(channels.filter(c => c.isActive).map(c => c._id.toString()));

        // Group by Contact ID
        const contactGroups = new Map<string, typeof conversations>();

        for (const conv of conversations)
        {
            if (!conv.contactId) continue; // Skip if no contact linked
            const contactId = conv.contactId.toString();
            if (!contactGroups.has(contactId))
            {
                contactGroups.set(contactId, []);
            }
            contactGroups.get(contactId)?.push(conv);
        }

        const result = [];

        for (const [contactId, group] of contactGroups)
        {
            // Sort by last message (descending)
            group.sort((a, b) => new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime());

            // 1. Try to find one linked to an active channel
            const activeConv = group.find(c => activeChannelIds.has(c.channelId.toString()));

            if (activeConv)
            {
                result.push(activeConv);
            } else
            {
                // 2. If no active channel, just take the most recent one
                result.push(group[0]);
            }
        }

        // Also include conversations without contactId (if any)
        const noContactConvs = conversations.filter(c => !c.contactId);
        result.push(...noContactConvs);

        // Final sort by last message
        return result.sort((a, b) => new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime());
    }

    async getMessages(conversationId: string) {
        const conversation = await this.conversationRepo.findById(conversationId);
        if (!conversation) return [];

        if (conversation.contactId)
        {
            // If linked to a contact, fetch messages from all conversations linked to this contact
            const allConversations = await this.conversationRepo.findAllByContactId(conversation.contactId.toString());
            const allConversationIds = allConversations.map(c => c._id.toString());

            // If only one conversation, just return its messages (optimization)
            if (allConversationIds.length === 1)
            {
                return this.messageRepo.findByConversationId(conversationId);
            } else
            {
                return this.messageRepo.findByConversationIds(allConversationIds);
            }
        }

        // Fallback for unlinked conversations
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
        const savedMessage = await this.messageRepo.create({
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

        const response = await this.wahaAdapter.sendInstantMessage(message, adapterConfig);

        if (response && response.key && response.key.id)
        {
            await this.messageRepo.update(savedMessage._id.toString(), {
                externalId: response.key.id,
                rawPayload: response
            });
            message.externalId = response.key.id;
        }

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

    async markAsRead(conversationId: string, tenantId: string) {
        const conversation = await this.conversationRepo.findById(conversationId);
        if (!conversation) throw new Error('Conversation not found');

        // Update DB
        await this.conversationRepo.update(conversationId, { unreadCount: 0 });

        // Call WAHA to mark as read
        const channel = await this.channelRepo.findById(conversation.channelId.toString());
        if (channel && channel.type === 'whatsapp')
        {
            const adapterConfig = {
                config: {
                    baseUrl: process.env.WAHA_URL || 'http://localhost:3000',
                    session: channel.name
                },
                tenantId: tenantId
            };
            await this.wahaAdapter.markMessagesAsRead(adapterConfig, conversation.externalId);
        }

        return { success: true };
    }
}
