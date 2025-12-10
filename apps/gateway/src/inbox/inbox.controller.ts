import { Router, Response } from 'express';
import { InboxService } from './inbox.service';
import { authenticate, AuthenticatedRequest } from '../auth/auth.middleware';

const router = Router();
const inboxService = new InboxService();

// Apply auth middleware to all routes
router.use(authenticate);

router.get('/conversations', async (req: AuthenticatedRequest, res: Response) => {
    try
    {
        const tenantId = req.user.tenantId;
        const conversations = await inboxService.getConversations(tenantId);
        res.json(conversations);
    } catch (error: any)
    {
        res.status(500).json({ message: error.message });
    }
});

router.get('/conversations/:id/messages', async (req: AuthenticatedRequest, res: Response) => {
    try
    {
        const messages = await inboxService.getMessages(req.params.id);
        res.json(messages);
    } catch (error: any)
    {
        res.status(500).json({ message: error.message });
    }
});

router.post('/conversations/:id/messages', async (req: AuthenticatedRequest, res: Response) => {
    try
    {
        const tenantId = req.user.tenantId;
        const { text } = req.body;
        const message = await inboxService.sendMessage(req.params.id, text, tenantId);
        res.json(message);
    } catch (error: any)
    {
        res.status(500).json({ message: error.message });
    }
});

router.post('/conversations/:id/read', async (req: AuthenticatedRequest, res: Response) => {
    try
    {
        const tenantId = req.user.tenantId;
        await inboxService.markAsRead(req.params.id, tenantId);
        res.json({ success: true });
    } catch (error: any)
    {
        res.status(500).json({ message: error.message });
    }
});

export const inboxRoutes = router;
