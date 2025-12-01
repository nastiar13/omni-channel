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
            direction: MessageDirection.INCOMING,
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
            const timeout = setTimeout(() => resolve(), ms);
            if (signal)
            {
                signal.addEventListener("abort", () => {
                    clearTimeout(timeout);
                    reject(new Error("Aborted"));
                });
            }
        });
    }

    private rand(min: number, max: number) {
        return Math.floor(Math.random() * (max - min + 1)) + min;
    }

    async sendMessage(message: UnifiedMessage, channelConfig: any, options?: SendMessageOptions): Promise<any> {
        const wahaUrl = channelConfig.config.baseUrl;
        const session = channelConfig.config.session || 'default';
        const chatId = message.conversationId;
        const text = message.content.text || '';
        const signal = options?.signal; // We need to extend SendMessageOptions to support signal

        console.log("message about to sent: " + text);

        try
        {
            if (signal?.aborted) throw new Error("Aborted");

            // Start Presence
            await this.setPresence(wahaUrl, session, 'online');

            // Initial delay
            await this.delay(this.rand(1000, 4000), signal);

            // Read messages
            await this.readMessages(wahaUrl, session, chatId);

            const initialDelay = this.rand(2000, 5000);
            await this.delay(initialDelay, signal);

            let remaining = text.length;

            while (remaining > 0)
            {
                if (signal?.aborted) throw new Error("Aborted");

                // Longer thinking time
                await this.delay(this.rand(500, 1500), signal);

                // Start typing
                await this.setTyping(wahaUrl, session, chatId, true);

                // Typing simulation
                const chunk = this.rand(40, 100);
                const typingTime = chunk * this.rand(50, 110);

                try
                {
                    await this.delay(typingTime, signal);
                } catch (e)
                {
                    await this.setTyping(wahaUrl, session, chatId, false);
                    throw e;
                }

                // Stop typing
                await this.setTyping(wahaUrl, session, chatId, false);

                remaining -= chunk;

                // Pause before next burst
                if (remaining > 0)
                {
                    await this.delay(this.rand(600, 1800), signal);
                }
            }

            // Final pause
            await this.delay(this.rand(300, 1200), signal);

            if (signal?.aborted) throw new Error("Aborted");

            // Send Message
            const payload: any = {
                chatId: chatId,
                session: session,
                text: text,
                reply_to: options?.replyToId || null,
                linkPreview: true
            };

            const response = await axios.post(`${wahaUrl}/api/sendText`, payload, { headers: WAHA_HEADERS });

            // Keep online for a bit then schedule offline (simplified)
            await this.setPresence(wahaUrl, session, 'online');

            return response.data;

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
            await axios.post(`${baseUrl}/api/${session}/presence`, { presence: status }, { headers: WAHA_HEADERS });
        } catch (e) { console.error("Error setting presence", e); }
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
            await this.setPresence(baseUrl, session, 'online');
        } catch (e) { console.error("Error reading messages", e); }
    }


    validateSignature(payload: any, signature: string, secret: string): boolean {
        // Implement HMAC validation if WAHA supports it/is configured
        // For now, return true
        return true;
    }
}
