import { Router } from 'express';
import { KnowledgeSource } from '@libs/database';
import { IngestionService } from '@libs/knowledge-base';

const router = Router();
const ingestionService = new IngestionService();

// GET /api/knowledge-base/sources
router.get('/sources', async (req, res) => {
    try
    {
        const sources = await KnowledgeSource.find().sort({ createdAt: -1 });
        res.json(sources);
    } catch (error)
    {
        console.error("Error fetching sources:", error);
        res.status(500).json({ error: "Failed to fetch sources" });
    }
});

// POST /api/knowledge-base/sources
router.post('/sources', async (req, res) => {
    try
    {
        const source = new KnowledgeSource(req.body);
        await source.save();
        res.status(201).json(source);
    } catch (error)
    {
        console.error("Error creating source:", error);
        res.status(500).json({ error: "Failed to create source" });
    }
});

// DELETE /api/knowledge-base/sources/:id
router.delete('/sources/:id', async (req, res) => {
    try
    {
        await KnowledgeSource.findByIdAndDelete(req.params.id);
        res.json({ success: true });
    } catch (error)
    {
        console.error("Error deleting source:", error);
        res.status(500).json({ error: "Failed to delete source" });
    }
});

// POST /api/knowledge-base/sources/:id/sync
router.post('/sources/:id/sync', async (req, res) => {
    try
    {
        const source = await KnowledgeSource.findById(req.params.id);
        if (!source)
        {
            return res.status(404).json({ error: "Source not found" });
        }

        // Trigger ingestion asynchronously
        ingestionService.ingestSource(source).then(async () => {
            source.lastSyncedAt = new Date();
            await source.save();
        }).catch(err => console.error("Ingestion failed:", err));

        res.json({ success: true, message: "Sync started" });
    } catch (error)
    {
        console.error("Error syncing source:", error);
        res.status(500).json({ error: "Failed to sync source" });
    }
});

export const knowledgeBaseRoutes = router;
