import { UnifiedMessage, MessageDirection, MessageType } from '@libs/core';
import { ChannelRepository } from '@libs/database';
import { AIService } from '../../ai-service/src/ai.service';
import { WahaAdapter } from '../../connectors/waha/src/waha.adapter';
import { InboxService } from '../../gateway/src/inbox/inbox.service';
import { RedisService } from '@libs/queue';
import * as dotenv from 'dotenv';

dotenv.config();

class SessionState {
    chatId: string;
    pendingMessages: UnifiedMessage[];
    currentProcessingMessages: UnifiedMessage[];
    status: 'idle' | 'processing';
    abortController: AbortController | null;
    debounceTimer: NodeJS.Timeout | null;
    historyUpdated: boolean;
    originalHistory: any; // Placeholder for history

    constructor(chatId: string) {
        this.chatId = chatId;
        this.pendingMessages = [];
        this.currentProcessingMessages = [];
        this.status = 'idle';
        this.abortController = null;
        this.debounceTimer = null;
        this.historyUpdated = false;
        this.originalHistory = null;
    }
}

export class RouterService {
    private aiService: AIService;
    private wahaAdapter: WahaAdapter;
    private inboxService: InboxService;
    private sessions: Map<string, SessionState>;
    private redisService: RedisService;
    private channelRepo: ChannelRepository;
    private readonly DEBOUNCE_MS = 2000;
    private readonly HISTORY_TTL = 60 * 60 * 24; // 24 hours

    constructor() {
        this.aiService = new AIService();
        this.wahaAdapter = new WahaAdapter();
        this.inboxService = new InboxService();
        this.redisService = new RedisService();
        this.channelRepo = new ChannelRepository();
        this.sessions = new Map();
    }

    private getSession(chatId: string): SessionState {
        if (!this.sessions.has(chatId))
        {
            this.sessions.set(chatId, new SessionState(chatId));
        }
        return this.sessions.get(chatId)!;
    }

    async routeMessage(message: UnifiedMessage) {
        const chatId = message.conversationId;
        const session = this.getSession(chatId);

        console.log(`📩 Received message from ${chatId}: "${message.content.text}"`);

        // Add to pending
        session.pendingMessages.push(message);

        // If processing, interrupt
        if (session.status === 'processing')
        {
            console.log(`⚠️ Interrupting current processing for ${chatId}`);
            if (session.abortController)
            {
                session.abortController.abort();
            }
        } else
        {
            // Debounce
            if (session.debounceTimer) clearTimeout(session.debounceTimer);
            session.debounceTimer = setTimeout(() => {
                this.processQueue(chatId);
            }, this.DEBOUNCE_MS);
        }
    }

    private async processQueue(chatId: string) {
        const session = this.getSession(chatId);

        if (session.pendingMessages.length === 0)
        {
            session.status = 'idle';
            return;
        }

        session.status = 'processing';
        session.historyUpdated = false;

        // Move pending to current
        session.currentProcessingMessages = [...session.pendingMessages];
        session.pendingMessages = [];

        // Combine text
        const combinedText = session.currentProcessingMessages.map(m => m.content.text).join("\n");
        console.log(`⚙️ Processing combined message for ${chatId}: "${combinedText}"`);

        session.abortController = new AbortController();
        const signal = session.abortController.signal;

        try
        {
            // 1. Get History (Redis -> DB Fallback)
            const redisKey = `history:${chatId}`;
            let history: any[] = [];
            const cachedHistory = await this.redisService.get(redisKey);

            if (cachedHistory)
            {
                history = JSON.parse(cachedHistory);
                console.log(`🧠 Loaded history from Redis for ${chatId}`);
            } else
            {
                console.log(`💾 Redis miss for ${chatId}, fetching from DB...`);
                const dbMessages = await this.inboxService.getChatHistory(session.currentProcessingMessages[0].channelId, chatId);

                history = dbMessages.map(msg => ({
                    role: msg.direction === 'incoming' ? 'user' : 'model',
                    parts: [{ text: msg.content.text || '' }]
                }));

                // Cache initial history
                if (history.length > 0)
                {
                    await this.redisService.set(redisKey, JSON.stringify(history), this.HISTORY_TTL);
                }
            }

            session.originalHistory = [];

            // 2. Call AI Service
            if (signal.aborted) throw new Error("Aborted");

            // Fetch Channel to get assigned AI Model
            // Optimization: Cache this lookup or populate it earlier
            const channel = await this.channelRepo.findById(session.currentProcessingMessages[0].channelId);
            console.log({ channel });


            if (!channel?.aiConfigId)
            {
                console.log(`⚠️ No AI Model assigned to channel ${session.currentProcessingMessages[0].channelId}. Skipping AI.`);
                return; // Or handle as "no-reply"
            }

            // Create a temporary message object for the AI service
            const tempMessage: UnifiedMessage = {
                ...session.currentProcessingMessages[0],
                content: { text: combinedText },
                // Pass the AI Config ID via tenantId (hacky but works for now, better to add explicit param)
                // Actually, let's update generateResponse to accept aiConfigId directly or just pass tenantId and let it find default?
                // The requirement is to use the SELECTED model.
                // So we should pass channel.aiConfigId.
            };

            // We need to update AIService signature to accept aiConfigId instead of tenantId, 
            // OR we pass tenantId AND aiConfigId.
            // Let's pass aiConfigId if available.
            const aiResult = await this.aiService.generateResponse(history, combinedText, channel.tenantId.toString(), channel.aiConfigId.toString());

            // 3. Update History in Redis
            if (signal.aborted) throw new Error("Aborted");

            // Append new exchange to history
            const newExchange = [
                { role: 'user', parts: [{ text: combinedText }] },
                { role: 'model', parts: [{ text: aiResult.text }] }
            ];
            const updatedHistory = [...history, ...newExchange].slice(-20); // Keep last 20

            await this.redisService.set(redisKey, JSON.stringify(updatedHistory), this.HISTORY_TTL);
            session.historyUpdated = true;

            // 4. Send Response
            if (signal.aborted) throw new Error("Aborted");

            if (aiResult.text)
            {
                const outgoingMessage: UnifiedMessage = {
                    ...tempMessage,
                    direction: MessageDirection.OUTGOING,
                    content: { text: aiResult.text },
                    timestamp: new Date(),
                    id: undefined,
                    externalId: 'generated_' + Date.now(),
                };

                // Route back to specific adapter
                if (tempMessage.channelType === 'whatsapp')
                {
                    const config = {
                        config: {
                            baseUrl: channel.config?.baseUrl || process.env.WAHA_BASE_URL || 'http://localhost:3000',
                            session: channel.name || 'default'
                        },
                        tenantId: tempMessage.tenantId
                    };

                    // Send to user first
                    const response = await this.wahaAdapter.sendMessage(outgoingMessage, config, { signal });
                    console.log(`WAHA Response for ${outgoingMessage.conversationId}:`, JSON.stringify(response));

                    // Update externalId if available
                    // Check for both key.id (Baileys/some versions) and id (standard WAHA)
                    const realId = response?.key?.id || response?.id;

                    if (realId)
                    {
                        console.log(`✅ Captured real externalId: ${realId}`);
                        outgoingMessage.externalId = realId;
                        outgoingMessage.rawPayload = response;
                    } else
                    {
                        console.warn(`⚠️ Could not capture externalId from WAHA response. Using generated ID: ${outgoingMessage.externalId}`);
                    }

                    // Save to DB
                    await this.inboxService.saveOutgoingMessage(outgoingMessage);
                }
            }

            session.status = 'idle';
            session.currentProcessingMessages = [];

        } catch (error: any)
        {
            if (error.message === "Aborted" || signal.aborted)
            {
                console.log(`🛑 Processing aborted for ${chatId}. Restoring state...`);

                // Restore messages
                session.pendingMessages = [...session.currentProcessingMessages, ...session.pendingMessages];

                // Revert history
                if (session.historyUpdated)
                {
                    console.log(`↺ Reverting history for ${chatId}`);
                    // this.aiService.setHistory(chatId, session.originalHistory); // Removed
                }

                // Restart immediately
                setTimeout(() => this.processQueue(chatId), 100);
            } else
            {
                console.error(`❌ Error processing queue for ${chatId}:`, error);
                session.status = 'idle';
            }
        }
    }
}
