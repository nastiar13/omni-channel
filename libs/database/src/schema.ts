import mongoose, { Schema, Document } from 'mongoose';
import { ChannelType, MessageDirection, MessageType } from '@libs/core';

// --- User Schema (Auth) ---
export interface IUser extends Document {
    email: string;
    passwordHash: string;
    name: string;
    role: 'admin' | 'agent';
    tenantId: mongoose.Types.ObjectId;
    createdAt: Date;
}

const UserSchema = new Schema({
    email: { type: String, required: true, unique: true },
    passwordHash: { type: String, required: true },
    name: { type: String, required: true },
    role: { type: String, enum: ['admin', 'agent'], default: 'admin' },
    tenantId: { type: Schema.Types.ObjectId, ref: 'Tenant', required: true },
    createdAt: { type: Date, default: Date.now },
});

export const UserModel = mongoose.model<IUser>('User', UserSchema);

// --- Contact Schema (CRM) ---
export interface IContact extends Document {
    tenantId: mongoose.Types.ObjectId;
    name: string;
    email?: string;
    phone?: string;
    tags: string[];
    metadata: any;
    createdAt: Date;
}

const ContactSchema = new Schema({
    tenantId: { type: Schema.Types.ObjectId, ref: 'Tenant', required: true },
    name: { type: String, required: true },
    email: { type: String },
    phone: { type: String },
    tags: [{ type: String }],
    metadata: { type: Schema.Types.Mixed, default: {} },
    createdAt: { type: Date, default: Date.now },
});

export const ContactModel = mongoose.model<IContact>('Contact', ContactSchema);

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
    status: string;
    phoneNumber?: string;
    aiConfigId?: mongoose.Types.ObjectId; // Linked AI Model
}

const ChannelSchema = new Schema({
    tenantId: { type: Schema.Types.ObjectId, ref: 'Tenant', required: true },
    type: { type: String, enum: Object.values(ChannelType), required: true },
    name: { type: String, required: true },
    credentials: { type: Schema.Types.Mixed, required: true }, // Should be encrypted in real app
    config: { type: Schema.Types.Mixed, default: {} },
    isActive: { type: Boolean, default: true },
    status: { type: String, default: 'STOPPED' },
    phoneNumber: { type: String },
    aiConfigId: { type: Schema.Types.ObjectId, ref: 'AIConfig' },
});

export const ChannelModel = mongoose.model<IChannel>('Channel', ChannelSchema);

// --- Conversation Schema ---
export interface IConversation extends Document {
    tenantId: mongoose.Types.ObjectId;
    channelId: mongoose.Types.ObjectId;
    externalId: string; // Chat ID from channel (e.g., phone number)
    contactId?: mongoose.Types.ObjectId; // Linked CRM Contact
    contact?: {
        id: string;
        name: string;
        avatar?: string;
    };
    status: 'active' | 'closed' | 'human_handoff';
    context: any; // AI context/memory
    lastMessage?: string;
    lastMessageAt: Date;
    unreadCount?: number;
}

const ConversationSchema = new Schema({
    tenantId: { type: Schema.Types.ObjectId, ref: 'Tenant', required: true },
    channelId: { type: Schema.Types.ObjectId, ref: 'Channel', required: true },
    externalId: { type: String, required: true },
    contactId: { type: Schema.Types.ObjectId, ref: 'Contact' },
    contact: { type: Schema.Types.Mixed },
    status: { type: String, enum: ['active', 'closed', 'human_handoff'], default: 'active' },
    context: { type: Schema.Types.Mixed, default: {} },
    lastMessage: { type: String },
    lastMessageAt: { type: Date, default: Date.now },
    unreadCount: { type: Number, default: 0 },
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
    status: 'sent' | 'delivered' | 'read' | 'failed';
    content: any;
    sender: {
        id: string;
        name?: string;
        avatar?: string;
    };
    rawPayload: any;
    createdAt: Date;
}

const MessageSchema = new Schema({
    conversationId: { type: Schema.Types.ObjectId, ref: 'Conversation', required: true },
    tenantId: { type: Schema.Types.ObjectId, ref: 'Tenant', required: true },
    externalId: { type: String },
    direction: { type: String, enum: Object.values(MessageDirection), required: true },
    type: { type: String, enum: Object.values(MessageType), required: true },
    status: { type: String, enum: ['sent', 'delivered', 'read', 'failed'], default: 'sent' },
    content: { type: Schema.Types.Mixed, required: true },
    sender: { type: Schema.Types.Mixed },
    rawPayload: { type: Schema.Types.Mixed },
    createdAt: { type: Date, default: Date.now },
});

export const MessageModel = mongoose.model<IMessage>('Message', MessageSchema);

// --- AI Config Schema ---
export interface IAIConfig extends Document {
    tenantId: mongoose.Types.ObjectId;
    name: string; // Model Name (e.g., "Sales Bot")
    description?: string;
    persona: string;
    knowledgeBase: string; // JSON string or text
    knowledgeSources: mongoose.Types.ObjectId[]; // Linked Knowledge Sources
    apiKey?: string; // Optional override
    modelName: string; // e.g. "gemini-2.0-flash"
    createdAt: Date;
    updatedAt: Date;
}

const AIConfigSchema = new Schema({
    tenantId: { type: Schema.Types.ObjectId, ref: 'Tenant', required: true }, // Removed unique: true
    name: { type: String, required: true },
    description: { type: String, default: '' },
    persona: { type: String, required: true },
    knowledgeBase: { type: String, default: '' },
    knowledgeSources: [{ type: Schema.Types.ObjectId, ref: 'KnowledgeSource' }],
    apiKey: { type: String },
    modelName: { type: String, default: 'gemini-2.0-flash' },
    createdAt: { type: Date, default: Date.now },
    updatedAt: { type: Date, default: Date.now },
});

// Update timestamp on save
AIConfigSchema.pre('save', function (next) {
    this.updatedAt = new Date();
    next();
});

export const AIConfigModel = mongoose.model<IAIConfig>('AIConfig', AIConfigSchema);
