import { Schema, model, Document, Types } from 'mongoose';

export interface IKnowledgeRecord extends Document {
    sourceId: Types.ObjectId;
    data: any; // The dynamic row data: { name: "Shirt", price: 100 }
    vectorId?: string; // ID in Qdrant
}

const KnowledgeRecordSchema = new Schema<IKnowledgeRecord>({
    sourceId: { type: Schema.Types.ObjectId, ref: 'KnowledgeSource', required: true, index: true },
    data: { type: Schema.Types.Mixed, required: true },
    vectorId: { type: String }
}, { timestamps: true });

export const KnowledgeRecord = model<IKnowledgeRecord>('KnowledgeRecord', KnowledgeRecordSchema);
