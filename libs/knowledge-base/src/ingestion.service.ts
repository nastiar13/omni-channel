import { KnowledgeBaseService } from './knowledge-base.service';

import * as XLSX from 'xlsx';
import * as fs from 'fs';

export class IngestionService {
    private kbService: KnowledgeBaseService;

    constructor() {
        this.kbService = new KnowledgeBaseService();
    }

    async ingestAllSources() {
        console.log("Starting ingestion...");
    }

    async ingestSource(source: any) {
        console.log(`Ingesting source: ${source.name} (${source.type})`);

        // Clear existing vectors for this source
        await this.kbService.clearSource(source._id);

        let content = "";

        if (source.type === 'TEXT')
        {
            content = source.config.text;
            if (content)
            {
                await this.processContent(content, { sourceId: source._id, sourceName: source.name });
            }
        } else if (source.type === 'DATABASE')
        {
            // Real Database Ingestion
            await this.processDatabaseToRecords(source);
        } else if (source.type === 'FILE')
        {
            // For FILE, we now create Records
            await this.processFileToRecords(source);
        }
    }

    private async processDatabaseToRecords(source: any) {
        const connectionString = source.config.connectionString;
        const collectionName = source.config.collection;

        if (!connectionString || !collectionName)
        {
            console.error("Missing connection string or collection name");
            return;
        }

        const mongoose = require('mongoose');
        let client;

        try
        {
            // Use Mongoose's underlying driver to connect to external DB
            client = await mongoose.mongo.MongoClient.connect(connectionString);
            const db = client.db(); // Uses the DB from connection string
            const collection = db.collection(collectionName);

            const documents = await collection.find({}).limit(1000).toArray(); // Limit for safety for now

            if (documents.length === 0)
            {
                console.log("No documents found in collection.");
                return;
            }

            // Auto-detect columns from first doc
            // Filter out _id if strict, or keep it. Let's keep keys that are not generated/internal if possible
            const firstDoc = documents[0];
            const columns = Object.keys(firstDoc)
                .filter(k => k !== '_id' && k !== '__v')
                .map(key => ({
                    key,
                    label: key,
                    type: 'text'
                }));

            // Save columns to Source Config
            source.config.columns = columns;
            source.markModified('config');
            await source.save();

            // Create Records
            const { KnowledgeRecordService } = require('./knowledge-record.service');
            const recordService = new KnowledgeRecordService();

            // Clear old records first to prevent duplicates
            await recordService.deleteRecordsBySource(source._id);

            for (const doc of documents)
            {
                // Remove _id from data payload to avoid confusion with our local record _id
                const { _id, ...data } = doc;
                await recordService.createRecord(source._id, data);
            }

            console.log(`Imported ${documents.length} records from database.`);

        } catch (error)
        {
            console.error("Database ingestion error:", error);
        } finally
        {
            if (client)
            {
                await client.close();
            }
        }
    }

    private async processFileToRecords(source: any) {
        const filePath = source.config.filePath;
        try
        {
            if (!fs.existsSync(filePath))
            {
                console.error(`File not found: ${filePath}`);
                return;
            }

            const workbook = XLSX.readFile(filePath);
            const sheetName = workbook.SheetNames[0];
            const worksheet = workbook.Sheets[sheetName];
            const jsonData = XLSX.utils.sheet_to_json(worksheet);

            if (jsonData.length === 0) return;

            // Auto-detect columns from first row
            const firstRow = jsonData[0] as object;
            const columns = Object.keys(firstRow).map(key => ({
                key,
                label: key,
                type: 'text' // Auto-detect later?
            }));

            // Save columns to Source Config
            source.config.columns = columns;
            // Mongoose might not detect deep change in Mixed type unless notified
            source.markModified('config');
            await source.save();

            // Create Records
            const { KnowledgeRecordService } = require('./knowledge-record.service');
            const recordService = new KnowledgeRecordService();

            // Clear old records first to prevent duplicates
            await recordService.deleteRecordsBySource(source._id);

            for (const row of jsonData)
            {
                await recordService.createRecord(source._id, row);
            }

            console.log(`Imported ${jsonData.length} records from file.`);

        } catch (error)
        {
            console.error("Error processing file:", error);
        }
    }

    private async mockFetchFromDb(connectionString: string): Promise<string> {
        // Simulate DB fetch
        return `Data from DB at ${connectionString}: The company policy on remote work is... [Simulated Content]`;
    }

    private async processContent(content: string, metadata: any) {
        // Simple chunking
        const chunkSize = 1000;
        for (let i = 0; i < content.length; i += chunkSize)
        {
            const chunk = content.slice(i, i + chunkSize);
            await this.kbService.addDocument(chunk, metadata);
        }
        console.log("Ingestion complete.");
    }
}
