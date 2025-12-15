import { QdrantClient } from '@qdrant/js-client-rest';
import { v4 as uuidv4 } from 'uuid';

export class QdrantService {
    private client: QdrantClient;
    private readonly collectionName = 'knowledge_base';

    constructor() {
        this.client = new QdrantClient({ url: 'http://localhost:6333' });
        this.init();
    }

    async init() {
        try
        {
            const result = await this.client.getCollections();
            const collectionExists = result.collections.some((c) => c.name === this.collectionName);

            if (!collectionExists)
            {
                console.log(`Creating collection: ${this.collectionName}`);
                await this.client.createCollection(this.collectionName, {
                    vectors: {
                        size: 768,
                        distance: 'Cosine',
                    },
                });
            }
        } catch (error)
        {
            console.error('Failed to connect to Qdrant or create collection', error);
        }
    }

    async upsertPoints(points: { id?: string; vector: number[]; payload: any }[]) {
        const pointsWithId = points.map(p => ({
            id: p.id || uuidv4(),
            vector: p.vector,
            payload: p.payload
        }));
        return this.client.upsert(this.collectionName, {
            points: pointsWithId,
        });
    }

    async search(vector: number[], limit: number = 5, filter?: any) {
        return this.client.search(this.collectionName, {
            vector,
            limit,
            with_payload: true,
            filter
        });
    }

    async deletePoints(params: any) {
        return this.client.delete(this.collectionName, params);
    }
}
