import { KnowledgeBaseService, IngestionService } from '@libs/knowledge-base';

async function verify() {
    console.log("Starting verification...");

    const kbService = new KnowledgeBaseService();
    const ingestionService = new IngestionService();

    // 1. Ingest a document
    console.log("Step 1: Ingesting...");
    const docText = "The project code name is Project Omega. Users should contact help@omega.com for support.";
    await kbService.addDocument(docText, { source: "manual-verify" });

    // Allow some time for Qdrant to index (usually instant but good measure)
    await new Promise(r => setTimeout(r, 1000));

    // 2. Retrieve
    console.log("Step 2: Retrieving...");
    const query = "What is the project code name?";
    const results = await kbService.retrieveContext(query);

    console.log("Query:", query);
    console.log("Results:", results);

    if (results.some(r => r.includes("Project Omega")))
    {
        console.log("SUCCESS: Retrieved correct information.");
    } else
    {
        console.error("FAILURE: Did not retrieve correct information.");
    }
}

verify().catch(console.error);
