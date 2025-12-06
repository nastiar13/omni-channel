import { UnifiedMessage, MessageDirection, MessageType } from '@libs/core';
import { ConversationModel, MessageModel } from '@libs/database';
import { AIService } from '../../ai-service/src/ai.service';
import { WahaAdapter } from '../../connectors/waha/src/waha.adapter';
import { InboxService } from '../../gateway/src/inbox/inbox.service';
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
    private readonly DEBOUNCE_MS = 2000;

    constructor() {
        this.aiService = new AIService();
        this.wahaAdapter = new WahaAdapter();
        this.inboxService = new InboxService();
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
            // 1. Get History
            const history = this.aiService.getHistory(chatId);
            session.originalHistory = [...history];

            // 2. Call AI Service
            if (signal.aborted) throw new Error("Aborted");

            // Create a temporary message object for the AI service
            const tempMessage: UnifiedMessage = {
                ...session.currentProcessingMessages[0],
                content: { text: combinedText }
            };

            const aiResult = await this.aiService.generateResponse(history, combinedText);

            // 3. Update History
            if (signal.aborted) throw new Error("Aborted");
            this.aiService.setHistory(chatId, aiResult.newHistory);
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
                        config: { baseUrl: process.env.WAHA_BASE_URL || 'http://localhost:3000' }, // Should be config from DB
                        tenantId: tempMessage.tenantId
                    };

                    // Send to user first
                    await this.wahaAdapter.sendMessage(outgoingMessage, config, { signal });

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
                    this.aiService.setHistory(chatId, session.originalHistory);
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
