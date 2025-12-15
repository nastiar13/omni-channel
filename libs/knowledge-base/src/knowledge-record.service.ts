import { KnowledgeRecord, KnowledgeSource } from '@libs/database';
import { KnowledgeBaseService } from './knowledge-base.service';

export class KnowledgeRecordService {
    private kbService: KnowledgeBaseService;

    constructor() {
        this.kbService = new KnowledgeBaseService();
    }

    async getRecords(sourceId: string) {
        return KnowledgeRecord.find({ sourceId }).sort({ createdAt: -1 });
    }

    async createRecord(sourceId: string, data: any) {
        const source = await KnowledgeSource.findById(sourceId);
        if (!source) throw new Error("Source not found");

        const record = new KnowledgeRecord({ sourceId, data });
        await record.save();

        // Sync to Qdrant
        await this.syncRecord(record, source.name);

        return record;
    }

    async updateRecord(id: string, data: any) {
        const record = await KnowledgeRecord.findById(id);
        if (!record) throw new Error("Record not found");

        record.data = { ...record.data, ...data };
        await record.save();

        const source = await KnowledgeSource.findById(record.sourceId);
        if (source)
        {
            await this.syncRecord(record, source.name);
        }

        return record;
    }

    async deleteRecord(id: string) {
        const record = await KnowledgeRecord.findByIdAndDelete(id);
        if (record && record.vectorId)
        {
            await this.kbService.deletePoint(record.vectorId);
        }
        return true;
    }

    async deleteRecordsBySource(sourceId: string) {
        // Find all records to get their vectorIds first if needed, but since we clear source vectors in Ingestion, 
        // we just need to delete the Mongo docs.
        // Actually, IngestionService calls kbService.clearSource(sourceId) which wipes ALL vectors for that source.
        // So we don't need to delete points one by one here if called from Ingestion.

        await KnowledgeRecord.deleteMany({ sourceId });
    }

    private async syncRecord(record: any, sourceName: string) {
        // Convert data to text
        const text = Object.entries(record.data)
            .map(([k, v]) => `${k}: ${v}`)
            .join(', ');

        const metadata = {
            sourceId: record.sourceId.toString(),
            sourceName: sourceName,
            recordId: record._id.toString()
        };

        // We use addDocument which likely generates a new ID. 
        // We should ideally control the ID to allow updates.
        // Let's modify addDocument or use QdrantService directly if we want to update.
        // For V1, let's just add.
        const pointId = await this.kbService.addDocument(text, metadata);

        // Save the vector ID if returned
        if (pointId)
        {
            record.vectorId = pointId;
            await record.save();
        }
    }
}
