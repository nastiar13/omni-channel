import { WorkerService } from '@libs/queue';
import { ConversationRepository, MessageRepository, ChannelRepository, ContactRepository } from '@libs/database';
import { WahaAdapter } from '../../../connectors/waha/src/waha.adapter';
import { Job } from 'bullmq';

export class SyncWorker extends WorkerService {
    private conversationRepo: ConversationRepository;
    private messageRepo: MessageRepository;
    private contactRepo: ContactRepository;
    private channelRepo: ChannelRepository;
    private wahaAdapter: WahaAdapter;

    constructor() {
        super('sync-conversations');
        this.conversationRepo = new ConversationRepository();
        this.messageRepo = new MessageRepository();
        this.contactRepo = new ContactRepository();
        this.channelRepo = new ChannelRepository();
        this.wahaAdapter = new WahaAdapter();
    }

    async process(job: Job): Promise<any> {
        const { channelId, tenantId, adapterConfig } = job.data;
        console.log(`Processing sync job for channel ${channelId}`);

        try
        {
            const chats = await this.wahaAdapter.getChats(adapterConfig);
            console.log(`Syncing ${chats.length} chats for channel ${channelId}`);

            for (const chat of chats)
            {
                const chatId = typeof chat.id === 'string' ? chat.id : (chat.id._serialized || chat.id.user);

                // Filter out invalid chats
                if (chatId === 'true@s.whatsapp.net')
                {
                    console.log(`Skipping invalid chat: ${chatId}`);
                    continue;
                }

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
                    conversation = await this.conversationRepo.create({
                        tenantId: tenantId as any,
                        channelId: channelId as any,
                        externalId: normalizedChatId,
                        contactId: contact._id as any,
                        contact: {
                            id: contact._id.toString(),
                            name: contact.name,
                            avatar: chat.picture || null
                        },
                        lastMessage: 'Synced',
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

        } catch (error)
        {
            console.error('Sync job failed', error);
            throw error;
        }
    }
}
