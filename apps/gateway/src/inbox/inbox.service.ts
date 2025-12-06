import { ConversationRepository, MessageRepository, ChannelRepository, ContactRepository } from '@libs/database';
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

        await this.wahaAdapter.sendMessage(message, adapterConfig);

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

        const chats = await this.wahaAdapter.getChats(adapterConfig);
        console.log(`Syncing ${chats.length} chats for channel ${channelId}`);
        console.log('Sample chat:', JSON.stringify(chats[0], null, 2));

        for (const chat of chats)
        {
            // WAHA chat object structure based on logs: 
            // { "id": "6285712005009@s.whatsapp.net", "conversationTimestamp": 1764956799 }

            const chatId = typeof chat.id === 'string' ? chat.id : (chat.id._serialized || chat.id.user);
            const contactId = chatId.split('@')[0];
            const contactName = chat.name || chat.pushname || contactId;
            const timestamp = chat.conversationTimestamp || chat.timestamp || Date.now() / 1000;

            // 1. Find or Create Contact
            let contact = await this.contactRepo.findByPhone(tenantId, contactId);
            if (!contact)
            {
                contact = await this.contactRepo.create({
                    tenantId: tenantId as any,
                    name: contactName,
                    phone: contactId,
                    metadata: { avatar: chat.picture || null }
                });
            }

            // 2. Find or Create Conversation
            const normalizedChatId = chatId.split('@')[0];

            // Try to find by Contact ID first
            let conversation = await this.conversationRepo.findByContactId(channelId, contact._id.toString());

            if (!conversation)
            {
                conversation = await this.conversationRepo.findByExternalId(channelId, normalizedChatId);
            }

            if (!conversation)
            {
                await this.conversationRepo.create({
                    tenantId: tenantId as any,
                    channelId: channelId as any,
                    externalId: normalizedChatId,
                    contactId: contact._id as any,
                    contact: {
                        id: contact._id.toString(),
                        name: contact.name,
                        avatar: chat.picture || null
                    },
                    lastMessage: 'Synced', // We might need to fetch last message separately if not in chat obj
                    lastMessageAt: new Date(timestamp * 1000),
                    unreadCount: chat.unreadCount || 0,
                    status: 'active'
                });
            } else
            {
                // Update existing conversation with latest info
                await this.conversationRepo.update(conversation._id.toString(), {
                    contactId: contact._id as any,
                    contact: {
                        id: contact._id.toString(),
                        name: contact.name,
                        avatar: chat.picture || null
                    },
                    unreadCount: chat.unreadCount || 0,
                    lastMessageAt: new Date(timestamp * 1000)
                });
            }

            // 3. Sync Messages
            try
            {
                const messages = await this.wahaAdapter.getChatMessages(adapterConfig, chatId, 50); // Fetch last 50 messages
                console.log(`Fetched ${messages.length} messages for chat ${chatId}`);

                for (const msg of messages)
                {
                    // Normalize message
                    const normalizedMsg = await this.wahaAdapter.normalize({ event: 'message', payload: msg }, { tenantId, channelId });

                    if (normalizedMsg && conversation)
                    {
                        // Check if message already exists
                        const existingMessage = await this.messageRepo.findByExternalId(normalizedMsg.externalId);
                        if (!existingMessage)
                        {
                            await this.messageRepo.create({
                                tenantId: tenantId as any,
                                conversationId: conversation._id as any,
                                externalId: normalizedMsg.externalId,
                                direction: normalizedMsg.direction,
                                type: normalizedMsg.type,
                                content: normalizedMsg.content,
                                sender: {
                                    id: normalizedMsg.sender.id.split('@')[0], // Normalize sender ID
                                    name: normalizedMsg.sender.name,
                                    avatar: contact.metadata?.avatar
                                },
                                createdAt: normalizedMsg.timestamp,
                                status: 'read', // Assume synced messages are read/delivered
                                rawPayload: msg
                            });
                        }
                    }
                }

                // Update last message from the latest synced message if available
                if (messages.length > 0 && conversation)
                {
                    const lastMsg = messages[messages.length - 1];
                    const normalizedLastMsg = await this.wahaAdapter.normalize({ event: 'message', payload: lastMsg }, { tenantId, channelId });

                    if (normalizedLastMsg)
                    {
                        await this.conversationRepo.update(conversation._id.toString(), {
                            lastMessage: normalizedLastMsg.content.text || (normalizedLastMsg.type === 'image' ? 'Image' : 'Media'),
                            lastMessageAt: normalizedLastMsg.timestamp
                        });
                    }
                }

            } catch (error)
            {
                console.error(`Failed to sync messages for chat ${chatId}`, error);
            }
        }

        return { synced: chats.length };
    }
}
