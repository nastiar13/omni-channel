import { KnowledgeBaseService } from './knowledge-base.service';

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
        } else if (source.type === 'DATABASE')
        {
            // Mock fetching from DB
            content = await this.mockFetchFromDb(source.config.connectionString);
        }

        if (content)
        {
            await this.processContent(content, { sourceId: source._id, sourceName: source.name });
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
