import mongoose, { Schema, Document } from 'mongoose';
import { ChannelType, MessageDirection, MessageType } from '../../core/src/interfaces';

// --- Tenant Schema ---
export interface ITenant extends Document {
    name: string;
    apiKey: string; // For API access
    plan: string;
    createdAt: Date;
}

const TenantSchema = new Schema({
    name: { type: String, required: true },
    apiKey: { type: String, required: true, unique: true },
    plan: { type: String, default: 'free' },
    createdAt: { type: Date, default: Date.now },
});

export const TenantModel = mongoose.model<ITenant>('Tenant', TenantSchema);

// --- Channel Schema ---
export interface IChannel extends Document {
    tenantId: mongoose.Types.ObjectId;
    type: ChannelType;
    name: string;
    credentials: any; // Encrypted credentials (token, secret, etc.)
    config: any; // Webhook URL, settings
    isActive: boolean;
}

const ChannelSchema = new Schema({
    tenantId: { type: Schema.Types.ObjectId, ref: 'Tenant', required: true },
    type: { type: String, enum: Object.values(ChannelType), required: true },
    name: { type: String, required: true },
    credentials: { type: Schema.Types.Mixed, required: true }, // Should be encrypted in real app
    config: { type: Schema.Types.Mixed, default: {} },
    isActive: { type: Boolean, default: true },
});

export const ChannelModel = mongoose.model<IChannel>('Channel', ChannelSchema);

// --- Conversation Schema ---
export interface IConversation extends Document {
    tenantId: mongoose.Types.ObjectId;
    channelId: mongoose.Types.ObjectId;
    externalId: string; // Chat ID from channel (e.g., phone number)
    status: 'active' | 'closed' | 'human_handoff';
    context: any; // AI context/memory
    lastMessageAt: Date;
}

const ConversationSchema = new Schema({
    tenantId: { type: Schema.Types.ObjectId, ref: 'Tenant', required: true },
    channelId: { type: Schema.Types.ObjectId, ref: 'Channel', required: true },
    externalId: { type: String, required: true },
    status: { type: String, enum: ['active', 'closed', 'human_handoff'], default: 'active' },
    context: { type: Schema.Types.Mixed, default: {} },
    lastMessageAt: { type: Date, default: Date.now },
});

// Compound index for unique conversation per channel
ConversationSchema.index({ channelId: 1, externalId: 1 }, { unique: true });

export const ConversationModel = mongoose.model<IConversation>('Conversation', ConversationSchema);

// --- Message Schema ---
export interface IMessage extends Document {
    conversationId: mongoose.Types.ObjectId;
    tenantId: mongoose.Types.ObjectId;
    externalId: string;
    direction: MessageDirection;
    type: MessageType;
    content: any;
    rawPayload: any;
    createdAt: Date;
}

const MessageSchema = new Schema({
    conversationId: { type: Schema.Types.ObjectId, ref: 'Conversation', required: true },
    tenantId: { type: Schema.Types.ObjectId, ref: 'Tenant', required: true },
    externalId: { type: String },
    direction: { type: String, enum: Object.values(MessageDirection), required: true },
    type: { type: String, enum: Object.values(MessageType), required: true },
    content: { type: Schema.Types.Mixed, required: true },
    rawPayload: { type: Schema.Types.Mixed },
    createdAt: { type: Date, default: Date.now },
});

export const MessageModel = mongoose.model<IMessage>('Message', MessageSchema);
