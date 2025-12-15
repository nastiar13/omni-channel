import { Router } from 'express';
import { AIConfigService } from './ai-config.service';
import { authenticate } from '../auth/auth.middleware';

const router = Router();
const aiConfigService = new AIConfigService();

// Get All Models
router.get('/', authenticate, async (req: any, res) => {
    try
    {
        const tenantId = req.user.tenantId;
        const configs = await aiConfigService.getAll(tenantId);
        res.json(configs);
    } catch (error)
    {
        console.error('Error fetching AI configs:', error);
        res.status(500).json({ error: 'Failed to fetch AI configs' });
    }
});

// Create Model
router.post('/', authenticate, async (req: any, res) => {
    try
    {
        const tenantId = req.user.tenantId;
        const { name, description, persona, knowledgeBase, knowledgeSources, apiKey, modelName } = req.body;
        const config = await aiConfigService.create(tenantId, { name, description, persona, knowledgeBase, knowledgeSources, apiKey, modelName });
        res.json(config);
    } catch (error)
    {
        console.error('Error creating AI config:', error);
        res.status(500).json({ error: 'Failed to create AI config' });
    }
});

// Update Model
router.put('/:id', authenticate, async (req: any, res) => {
    try
    {
        const { name, description, persona, knowledgeBase, knowledgeSources, apiKey, modelName } = req.body;
        const config = await aiConfigService.update(req.params.id, { name, description, persona, knowledgeBase, knowledgeSources, apiKey, modelName });
        res.json(config);
    } catch (error)
    {
        console.error('Error updating AI config:', error);
        res.status(500).json({ error: 'Failed to update AI config' });
    }
});

// Test Model
router.post('/test', authenticate, async (req: any, res) => {
    try
    {
        const { persona, knowledgeBase, knowledgeSources, apiKey, modelName, userMessage } = req.body;

        // We need to import AIService here or use a simplified test logic
        // Since AIService is in another app, we might need to duplicate logic or import it if it's a library.
        // For now, let's use GoogleGenerativeAI directly here for testing to avoid circular deps or complex service calls.
        const { GoogleGenerativeAI } = require("@google/generative-ai");
        const { KnowledgeBaseService } = require('@libs/knowledge-base');

        const key = apiKey || process.env.GEMINI_API_KEY;
        if (!key) return res.status(400).json({ error: 'No API Key provided' });

        // Retrieve context from selected sources if any
        let context = "";

        // Static context (deprecated but supported)
        if (knowledgeBase) context += `\nSTATIC CONTEXT:\n${knowledgeBase}\n`;

        // Dynamic context from Qdrant if knowledgeSources are present
        if (knowledgeSources && knowledgeSources.length > 0 && userMessage)
        {
            try
            {
                const kbService = new KnowledgeBaseService();
                // We need to pass filters to retrieveContext to only search within these sourceIds
                // But KnowledgeBaseService.retrieveContext currently searches ALL sources or doesn't support filters.
                // We need to update KnowledgeBaseService.retrieveContext to accept a filter!

                // Temporary fix: Fetch from all (or we update retrieveContext later in this task)
                // Let's defer this specific line until we fix retrieval logic. 
                // For now, assume global retrieval or simple append.
                // context += ... 

                // Let's call the updated retrieval method we plan to add.
                const docs = await kbService.retrieveContext(userMessage, 3, knowledgeSources);
                if (docs.length > 0)
                {
                    context += `\nRETRIEVED KNOWLEDGE:\n${docs.join('\n\n')}\n`;
                }
            } catch (e)
            {
                console.error("Error retrieving context during test:", e);
            }
        }

        const genAI = new GoogleGenerativeAI(key);
        const model = genAI.getGenerativeModel({
            model: modelName || "gemini-2.0-flash",
            systemInstruction: `ROLE: ${persona}\nKNOWLEDGE: ${context}`
        });

        const result = await model.generateContent(userMessage || "Hello");
        const response = result.response.text();

        res.json({ response });
    } catch (error: any)
    {
        console.error('Error testing AI model:', error);
        res.status(500).json({ error: error.message || 'Failed to test model' });
    }
});

// Delete Model
router.delete('/:id', authenticate, async (req: any, res) => {
    try
    {
        await aiConfigService.delete(req.params.id);
        res.json({ success: true });
    } catch (error)
    {
        console.error('Error deleting AI config:', error);
        res.status(500).json({ error: 'Failed to delete AI config' });
    }
});

export const aiConfigRoutes = router;
