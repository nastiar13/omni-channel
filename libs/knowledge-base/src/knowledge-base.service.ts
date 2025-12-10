import { GoogleGenerativeAI } from '@google/generative-ai';
import { QdrantService } from './qdrant.client';

export class KnowledgeBaseService {
    private qdrant: QdrantService;
    private genAI: GoogleGenerativeAI;
    private embeddingModel: any;

    constructor() {
        this.qdrant = new QdrantService();
        const apiKey = process.env.GEMINI_API_KEY || '';
        this.genAI = new GoogleGenerativeAI(apiKey);
        this.embeddingModel = this.genAI.getGenerativeModel({ model: "text-embedding-004" });
    }

    async addDocument(text: string, metadata: any = {}) {
        try
        {
            const result = await this.embeddingModel.embedContent(text);
            const vector = result.embedding.values;

            await this.qdrant.upsertPoints([{
                vector,
                payload: {
                    content: text,
                    ...metadata,
                    createdAt: new Date().toISOString()
                }
            }]);
            return true;

        } catch (error)
        {
            console.error("Error adding document to knowledge base:", error);
            return false;
        }
    }

    async clearSource(sourceId: string) {
        try
        {
            await this.qdrant.deletePoints({
                must: [
                    { key: "sourceId", match: { value: sourceId } }
                ]
            });
            console.log(`Cleared source: ${sourceId}`);
            return true;
        } catch (error)
        {
            console.error(`Error clearing source ${sourceId}:`, error);
            return false;
        }
    }

    async retrieveContext(query: string, limit: number = 3): Promise<string[]> {
        try
        {
            const result = await this.embeddingModel.embedContent(query);
            const vector = result.embedding.values;

            const searchResult = await this.qdrant.search(vector, limit);

            return searchResult.map((item: any) => item.payload?.content).filter((c: any) => !!c);
        } catch (error)
        {
            console.error("Error retrieving context:", error);
            return [];
        }
    }
}
