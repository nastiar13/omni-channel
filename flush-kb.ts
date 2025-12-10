import { QdrantClient } from '@qdrant/js-client-rest';

async function main() {
    const client = new QdrantClient({ url: 'http://localhost:6333' });
    const collectionName = 'knowledge_base';

    try
    {
        console.log(`🗑️  Deleting collection: ${collectionName}...`);
        await client.deleteCollection(collectionName);
        console.log('✅ Collection deleted.');

        console.log(`✨ Recreating collection: ${collectionName}...`);
        await client.createCollection(collectionName, {
            vectors: {
                size: 768,
                distance: 'Cosine',
            },
        });
        console.log('✅ Collection recreated successfully.');
    } catch (error: any)
    {
        console.error('❌ Error flushing knowledge base:', error?.message || error);
    }
}

main();
