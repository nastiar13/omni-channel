import { Schema, model, Document } from 'mongoose';

export enum KnowledgeSourceType {
    DATABASE = 'DATABASE',
    PDF = 'PDF',
    TEXT = 'TEXT',
    WEBHOOK = 'WEBHOOK',
}

export interface IKnowledgeSource extends Document {
    name: string;
    type: KnowledgeSourceType;
    config: any;
    isActive: boolean;
    lastSyncedAt?: Date;
}

const KnowledgeSourceSchema = new Schema<IKnowledgeSource>({
    name: { type: String, required: true },
    type: { type: String, enum: Object.values(KnowledgeSourceType), required: true },
    config: { type: Object },
    isActive: { type: Boolean, default: false },
    lastSyncedAt: { type: Date },
}, { timestamps: true });

export const KnowledgeSource = model<IKnowledgeSource>('KnowledgeSource', KnowledgeSourceSchema);
