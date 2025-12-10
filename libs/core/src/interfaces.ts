export enum ChannelType {
    WHATSAPP = 'whatsapp',
    SHOPEE = 'shopee',
    TOKOPEDIA = 'tokopedia',
    TIKTOK = 'tiktok',
    TELEGRAM = 'telegram',
}

export enum MessageDirection {
    INCOMING = 'incoming',
    OUTGOING = 'outgoing',
}

export enum MessageType {
    TEXT = 'text',
    IMAGE = 'image',
    VIDEO = 'video',
    AUDIO = 'audio',
    FILE = 'file',
    LOCATION = 'location',
    UNKNOWN = 'unknown',
}

export interface UnifiedMessage {
    id?: string; // Internal ID
    externalId: string; // ID from the channel
    conversationId: string; // Unified conversation ID
    tenantId: string;
    channelId: string;
    channelType: ChannelType;
    direction: MessageDirection;
    type: MessageType;
    content: {
        text?: string;
        mediaUrl?: string;
        caption?: string;
        mimeType?: string;
        fileName?: string;
        latitude?: number;
        longitude?: number;
        payload?: any; // For buttons, interactive messages, etc.
    };
    sender: {
        id: string; // Phone number or user ID
        name?: string;
        avatarUrl?: string;
    };
    timestamp: Date;
    rawPayload: any; // Original payload for debugging/reprocessing
}

export interface SendMessageOptions {
    replyToId?: string; // For quoting messages
    signal?: AbortSignal;
}

export interface ChannelAdapter {
    /**
     * Normalize an incoming webhook payload into a UnifiedMessage.
     * Returns null if the payload is not a message (e.g. status update).
     */
    normalize(payload: any, channelConfig: any): Promise<UnifiedMessage | null>;

    /**
     * Send a UnifiedMessage to the channel.
     */
    sendMessage(message: UnifiedMessage, channelConfig: any, options?: SendMessageOptions): Promise<any>;

    /**
     * Validate the webhook signature.
     */
    validateSignature(payload: any, signature: string, secret: string): boolean;

    /**
     * Mark messages as read in the channel.
     */
    markMessagesAsRead(channelConfig: any, conversationId: string): Promise<any>;
}
