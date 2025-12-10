import { ChannelAdapter, UnifiedMessage, ChannelType, MessageDirection, MessageType, SendMessageOptions } from '../../../../libs/core/src/interfaces';
import axios from 'axios';
import * as dotenv from 'dotenv';

dotenv.config();

const WAHA_HEADERS = {
    'X-Api-Key': process.env.WAHA_API_KEY || "d05b50c1a54745e487716f0145c7dc31",
    'Content-Type': 'application/json'
};

export class WahaAdapter implements ChannelAdapter {
    async normalize(payload: any, channelConfig: any): Promise<UnifiedMessage | null> {
        // WAHA webhook payload structure (simplified example)
        // {
        //   "event": "message",
        //   "payload": {
        //     "id": "true_1234567890@c.us_3EB0...",
        //     "timestamp": 1698765432,
        //     "from": "1234567890@c.us",
        //     "body": "Hello world",
        //     "hasMedia": false
        //   }
        // }

        if (!payload || payload.event !== 'message')
        {
            return null;
        }

        const msg = payload.payload;
        if (!msg) return null;

        // Determine message type
        let type = MessageType.TEXT;
        let content: any = { text: msg.body };

        if (msg.hasMedia)
        {
            // In a real implementation, we would handle media download/url here
            type = MessageType.IMAGE; // Simplified
            content = { mediaUrl: msg.mediaUrl, caption: msg.body };
        }

        return {
            externalId: msg.id,
            conversationId: msg.from, // Using sender ID as conversation ID for simplicity
            tenantId: channelConfig.tenantId,
            channelId: channelConfig.channelId,
            channelType: ChannelType.WHATSAPP,
            direction: msg.fromMe ? MessageDirection.OUTGOING : MessageDirection.INCOMING,
            type: type,
            content: content,
            sender: {
                id: msg.from,
                name: msg._data?.notifyName || 'Unknown',
            },
            timestamp: new Date(msg.timestamp * 1000),
            rawPayload: payload,
        };
    }

    // Helper functions from legacy hooks.js
    private delay(ms: number, signal?: AbortSignal) {
        return new Promise<void>((resolve, reject) => {
            if (signal?.aborted) return reject(new Error("Aborted"));

            const onAbort = () => {
                clearTimeout(timeout);
                reject(new Error("Aborted"));
            };

            const timeout = setTimeout(() => {
                if (signal) signal.removeEventListener("abort", onAbort);
                resolve();
            }, ms);

            if (signal)
            {
                signal.addEventListener("abort", onAbort);
            }
        });
    }

    private rand(min: number, max: number) {
        return Math.floor(Math.random() * (max - min + 1)) + min;
    }

    private splitMessage(text: string): string[] {
        // Split by the [SPLIT] tag
        if (!text) return [];

        return text.split('[SPLIT]').map(chunk => chunk.trim()).filter(chunk => chunk.length > 0);
    }

    private presenceState: Map<string, {
        presenceInterval: NodeJS.Timeout | null;
        offlineTimeout: NodeJS.Timeout | null;
    }> = new Map();

    private getPresenceState(session: string) {
        if (!this.presenceState.has(session))
        {
            this.presenceState.set(session, { presenceInterval: null, offlineTimeout: null });
        }
        return this.presenceState.get(session)!;
    }

    private async startPresence(baseUrl: string, session: string) {
        const state = this.getPresenceState(session);

        this.cancelOffline(session);

        if (!state.presenceInterval)
        {
            // Send immediately
            await this.setPresence(baseUrl, session, 'online');

            // Then every 5 seconds
            state.presenceInterval = setInterval(() => {
                this.setPresence(baseUrl, session, 'online').catch(e => console.error("Presence refresh error", e));
            }, 5000);
        }
    }

    private async stopPresence(baseUrl: string, session: string) {
        const state = this.getPresenceState(session);

        if (state.presenceInterval)
        {
            clearInterval(state.presenceInterval);
            state.presenceInterval = null;
        }

        await this.setPresence(baseUrl, session, 'offline');
    }

    private scheduleOffline(baseUrl: string, session: string) {
        const state = this.getPresenceState(session);

        if (state.offlineTimeout) clearTimeout(state.offlineTimeout);

        state.offlineTimeout = setTimeout(() => {
            console.log(`⏳ No new messages for 1 minute → going offline for session ${session}`);
            this.stopPresence(baseUrl, session);
        }, 60000);
    }

    private cancelOffline(session: string) {
        const state = this.getPresenceState(session);
        if (state.offlineTimeout)
        {
            clearTimeout(state.offlineTimeout);
            state.offlineTimeout = null;
            console.log(`❌ Offline canceled (new message arrived) for session ${session}`);
        }
    }

    async sendMessage(message: UnifiedMessage, channelConfig: any, options?: SendMessageOptions): Promise<any> {
        const wahaUrl = channelConfig.config.baseUrl;
        const session = channelConfig.config.session || 'default';
        const chatId = message.conversationId;
        const fullText = message.content.text || '';
        const signal = options?.signal;

        console.log("message about to sent: " + fullText);

        try
        {
            if (signal?.aborted) throw new Error("Aborted");

            // Start Presence & Cancel Offline
            await this.startPresence(wahaUrl, session);

            // Initial delay
            await this.delay(this.rand(1000, 2000), signal);

            // Read messages
            await this.readMessages(wahaUrl, session, chatId);

            const initialDelay = this.rand(800, 1500);
            await this.delay(initialDelay, signal);

            // Split message into chunks
            const chunks = this.splitMessage(fullText);
            let lastResponse = null;

            for (let i = 0; i < chunks.length; i++)
            {
                const text = chunks[i];
                let remaining = text.length;

                // Start typing
                await this.setTyping(wahaUrl, session, chatId, true);

                while (remaining > 0)
                {
                    if (signal?.aborted) throw new Error("Aborted");

                    // Longer thinking time for first chunk, shorter for subsequent
                    const thinkTime = i === 0 ? this.rand(800, 1200) : this.rand(400, 800);
                    await this.delay(thinkTime, signal);

                    // Typing simulation
                    const chunkLen = this.rand(30, 60);
                    const typingTime = chunkLen * this.rand(50, 80);

                    try
                    {
                        await this.delay(typingTime, signal);
                    } catch (e)
                    {
                        await this.setTyping(wahaUrl, session, chatId, false);
                        throw e;
                    }

                    remaining -= chunkLen;

                    // Pause before next typing burst within same message
                    if (remaining > 0)
                    {
                        await this.delay(this.rand(500, 1500), signal);
                    }
                }

                // Stop typing
                await this.setTyping(wahaUrl, session, chatId, false);

                // Final pause before send
                await this.delay(this.rand(400, 800), signal);

                if (signal?.aborted) throw new Error("Aborted");

                // Send Message Chunk
                const payload: any = {
                    chatId: chatId,
                    session: session,
                    text: text,
                    reply_to: (i === 0 && options?.replyToId) ? options.replyToId : null, // Only reply to first chunk
                    linkPreview: true
                };

                console.log({ sentTextPayload: payload });


                lastResponse = await axios.post(`${wahaUrl}/api/sendText`, payload, { headers: WAHA_HEADERS });

                // Pause between messages (chunks)
                if (i < chunks.length - 1)
                {
                    await this.delay(this.rand(1000, 2500), signal);
                }
            }

            // Schedule Offline instead of just setting presence
            this.scheduleOffline(wahaUrl, session);

            return lastResponse?.data;

        } catch (e: any)
        {
            if (e.message === "Aborted")
            {
                console.log("⚠️ Message sending aborted for:", chatId);
            } else
            {
                console.error("❌ Error sending WA message:", e.response?.data || e);
            }
            throw e;
        }
    }

    private async setPresence(baseUrl: string, session: string, status: 'online' | 'offline') {
        try
        {
            console.log({ session, status });

            await axios.post(`${baseUrl}/api/${session}/presence`, { presence: status }, { headers: WAHA_HEADERS });
        } catch (e)
        {
            // console.error("Error setting presence", e);
            console.log("Error setting presence");
        }
    }

    private async setTyping(baseUrl: string, session: string, chatId: string, typing: boolean) {
        try
        {
            const endpoint = typing ? 'startTyping' : 'stopTyping';
            await axios.post(`${baseUrl}/api/${endpoint}`, { session, chatId }, { headers: WAHA_HEADERS });
        } catch (e) { console.error(`Error ${typing ? 'start' : 'stop'}Typing`, e); }
    }

    private async readMessages(baseUrl: string, session: string, chatId: string) {
        try
        {
            // Note: The legacy code used a specific path structure, adapting to standard WAHA API if needed
            // Legacy: /${SESSION_ID}/chats/${chatId}/messages/read
            await axios.post(`${baseUrl}/api/${session}/chats/${chatId}/messages/read`, {
                messages: 5,
                days: 7,
                session: session,
                chatId: chatId
            }, { headers: WAHA_HEADERS });
            // We don't need to set presence here anymore as startPresence handles it
        } catch (e) { console.error("Error reading messages", e); }
    }


    validateSignature(payload: any, signature: string, secret: string): boolean {
        // Implement HMAC validation if WAHA supports it/is configured
        // For now, return true
        return true;
    }

    async getChats(channelConfig: any): Promise<any[]> {
        const wahaUrl = channelConfig.config.baseUrl;
        const session = channelConfig.config.session || 'default';

        try
        {
            const response = await axios.get(`${wahaUrl}/api/${session}/chats`, { headers: WAHA_HEADERS });
            return response.data;
        } catch (e: any)
        {
            console.error("Error fetching chats from WAHA:", e.response?.data || e);
            return [];
        }
    }
    async getChatMessages(channelConfig: any, chatId: string, limit: number = 50): Promise<any[]> {
        const wahaUrl = channelConfig.config.baseUrl;
        const session = channelConfig.config.session || 'default';

        try
        {
            const response = await axios.get(`${wahaUrl}/api/${session}/chats/${chatId}/messages?limit=${limit}`, { headers: WAHA_HEADERS });
            return response.data;
        } catch (e: any)
        {
            console.error(`Error fetching messages for chat ${chatId} from WAHA:`, e.response?.data || e);
            return [];
        }
    }

    async sendInstantMessage(message: UnifiedMessage, channelConfig: any): Promise<any> {
        const wahaUrl = channelConfig.config.baseUrl;
        const session = channelConfig.config.session || 'default';
        const chatId = message.conversationId;
        const text = message.content.text || '';

        const payload: any = {
            chatId: chatId,
            session: session,
            text: text,
            linkPreview: true
        };

        try
        {
            const response = await axios.post(`${wahaUrl}/api/sendText`, payload, { headers: WAHA_HEADERS });
            return response.data;
        } catch (e: any)
        {
            console.error("❌ Error sending instant WA message:", e.response?.data || e);
            throw e;
        }
    }

    async markMessagesAsRead(channelConfig: any, conversationId: string): Promise<any> {
        const wahaUrl = channelConfig.config.baseUrl;
        const session = channelConfig.config.session || 'default';

        try
        {
            await this.readMessages(wahaUrl, session, conversationId);
            return { success: true };
        } catch (e: any)
        {
            console.error("Error marking messages as read:", e);
            return { success: false, error: e.message };
        }
    }
}
