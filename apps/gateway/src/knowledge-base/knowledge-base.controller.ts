import { Router } from 'express';
import { KnowledgeSource } from '@libs/database';
import { IngestionService } from '@libs/knowledge-base';

import multer from 'multer';
import * as fs from 'fs';
import * as path from 'path';

const router = Router();
const ingestionService = new IngestionService();

// Configure Multer
const upload = multer({
    dest: 'uploads/',
    limits: { fileSize: 10 * 1024 * 1024 } // 10MB limit
});

// Ensure uploads directory exists
if (!fs.existsSync('uploads'))
{
    fs.mkdirSync('uploads');
}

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
router.post('/sources', upload.single('file'), async (req, res) => {
    try
    {
        const { name, type, isActive } = req.body;
        let config = req.body.config;

        // If coming from FormData, config might be a string
        if (typeof config === 'string')
        {
            try
            {
                config = JSON.parse(config);
            } catch (e)
            {
                // Keep as string if not JSON (e.g. simple text)
                // But specifically for TEXT type we expect object { text: ... } or similar?
                // The frontend sends { text: ... } stringified?
                console.warn("Config parsing failed or raw string used");
            }
        }

        if (req.file)
        {
            config = {
                filePath: req.file.path,
                originalName: req.file.originalname,
                mimeType: req.file.mimetype
            };
        }

        const source = new KnowledgeSource({
            name,
            type,
            config,
            isActive: isActive === 'true' || isActive === true
        });

        await source.save();

        // Trigger initial ingestion
        ingestionService.ingestSource(source).catch(console.error);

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

// PUT /api/knowledge-base/sources/:id
router.put('/sources/:id', async (req, res) => {
    try
    {
        const { name, config, isActive } = req.body;
        const updateData: any = {};
        if (name) updateData.name = name;
        if (config) updateData.config = config; // Full replacement or merge? Using set for now.
        if (isActive !== undefined) updateData.isActive = isActive;

        const source = await KnowledgeSource.findByIdAndUpdate(
            req.params.id,
            { $set: updateData },
            { new: true }
        );

        if (!source) return res.status(404).json({ error: "Source not found" });

        res.json(source);
    } catch (error)
    {
        console.error("Error updating source:", error);
        res.status(500).json({ error: "Failed to update source" });
    }
});


const { KnowledgeRecord } = require('@libs/database');

// POST /api/knowledge-base/sources/:id/columns/rename
router.post('/sources/:id/columns/rename', async (req, res) => {
    try
    {
        const { oldKey, newKey, newLabel } = req.body;
        if (!oldKey || !newKey || !newLabel) return res.status(400).json({ error: "Missing required fields" });

        const source = await KnowledgeSource.findById(req.params.id);
        if (!source) return res.status(404).json({ error: "Source not found" });

        // 1. Update Source Config
        const columns = source.config.columns || [];
        const colIndex = columns.findIndex((c: any) => c.key === oldKey);

        if (colIndex === -1) return res.status(404).json({ error: "Column not found" });

        columns[colIndex].key = newKey;
        columns[colIndex].label = newLabel;

        source.markModified('config');
        await source.save();

        // 2. Migrate Data in Records
        if (oldKey !== newKey)
        {
            // Using updateMany with pipeline to rename field
            // Requires MongoDB 4.2+
            await KnowledgeRecord.updateMany(
                { sourceId: source._id },
                [
                    {
                        $set: {
                            [`data.${newKey}`]: `$data.${oldKey}`
                        }
                    },
                    {
                        $unset: [`data.${oldKey}`]
                    }
                ]
            );
        }

        res.json({ success: true, source });
    } catch (error)
    {
        console.error("Error renaming column:", error);
        res.status(500).json({ error: "Failed to rename column" });
    }
});

// POST /api/knowledge-base/sources/:id/columns/delete
router.post('/sources/:id/columns/delete', async (req, res) => {
    try
    {
        const { key } = req.body;
        if (!key) return res.status(400).json({ error: "Missing required fields" });

        const source = await KnowledgeSource.findById(req.params.id);
        if (!source) return res.status(404).json({ error: "Source not found" });

        // 1. Update Source Config
        const columns = source.config.columns || [];
        const newColumns = columns.filter((c: any) => c.key !== key);

        source.config.columns = newColumns;
        source.markModified('config');
        await source.save();

        // 2. Remove Data from Records
        await KnowledgeRecord.updateMany(
            { sourceId: source._id },
            { $unset: { [`data.${key}`]: "" } }
        );

        res.json({ success: true, source });
    } catch (error)
    {
        console.error("Error deleting column:", error);
        res.status(500).json({ error: "Failed to delete column" });
    }
});

import { KnowledgeRecordService } from '@libs/knowledge-base';
const recordService = new KnowledgeRecordService();

// ... existing code ...

// POST /api/knowledge-base/sources/:id/sync
router.post('/sources/:id/sync', async (req, res) => {
    // ... existing sync logic ...
    try
    {
        const source = await KnowledgeSource.findById(req.params.id);
        if (!source) return res.status(404).json({ error: "Source not found" });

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

// Records API

// GET /api/knowledge-base/sources/:id/records
router.get('/sources/:id/records', async (req, res) => {
    try
    {
        const records = await recordService.getRecords(req.params.id);
        res.json(records);
    } catch (error)
    {
        res.status(500).json({ error: "Failed to fetch records" });
    }
});

// POST /api/knowledge-base/records
router.post('/records', async (req, res) => {
    try
    {
        const { sourceId, data } = req.body;
        const record = await recordService.createRecord(sourceId, data);
        res.status(201).json(record);
    } catch (error)
    {
        console.error(error);
        res.status(500).json({ error: "Failed to create record" });
    }
});

// PUT /api/knowledge-base/records/:id
router.put('/records/:id', async (req, res) => {
    try
    {
        const record = await recordService.updateRecord(req.params.id, req.body.data);
        res.json(record);
    } catch (error)
    {
        res.status(500).json({ error: "Failed to update record" });
    }
});

// DELETE /api/knowledge-base/records/:id
router.delete('/records/:id', async (req, res) => {
    try
    {
        await recordService.deleteRecord(req.params.id);
        res.json({ success: true });
    } catch (error)
    {
        res.status(500).json({ error: "Failed to delete record" });
    }
});

export const knowledgeBaseRoutes = router;
