import { Request, Response, Router } from 'express';
import { ChannelsService } from './channels.service';
import { authenticate, AuthenticatedRequest } from '../auth/auth.middleware';
import { InboxService } from '../inbox/inbox.service';

const router = Router();
const channelsService = new ChannelsService();
const inboxService = new InboxService();

// Protect all routes
router.use(authenticate);

router.get('/', async (req: AuthenticatedRequest, res: Response) => {
    try
    {
        const tenantId = req.user.tenantId;
        const channels = await channelsService.getChannels(tenantId);
        res.json(channels);
    } catch (error: any)
    {
        res.status(500).json({ message: error.message });
    }
});

router.post('/', async (req: AuthenticatedRequest, res: Response) => {
    try
    {
        const tenantId = req.user.tenantId;
        const channel = await channelsService.createChannel(tenantId, req.body);
        res.json(channel);
    } catch (error: any)
    {
        res.status(500).json({ message: error.message });
    }
});

// Get Channel by ID
router.get('/:id', authenticate, async (req: any, res) => {
    try
    {
        const channel = await channelsService.getChannel(req.params.id);
        if (!channel) return res.status(404).json({ error: 'Channel not found' });

        // Populate AI Config if needed (simple manual population for now or rely on repo)
        // In a real app, use .populate('aiConfigId') in repository

        res.json(channel);
    } catch (error)
    {
        res.status(500).json({ error: 'Failed to fetch channel' });
    }
});

// Update Channel (Status or Config)
router.patch('/:id', authenticate, async (req: any, res) => {
    try
    {
        const { status, config, aiConfigId } = req.body;
        const updateData: any = {};
        if (status) updateData.status = status;
        if (config) updateData.config = config;
        if (aiConfigId !== undefined) updateData.aiConfigId = aiConfigId;

        const channel = await channelsService.updateChannel(req.params.id, updateData);
        res.json(channel);
    } catch (error)
    {
        res.status(500).json({ error: 'Failed to update channel' });
    }
});

router.get('/:id/qr', async (req: AuthenticatedRequest, res: Response) => {
    try
    {
        const qrCode = await channelsService.getQrCode(req.params.id);
        if (qrCode)
        {
            res.json({ qrCode });
        } else
        {
            res.status(404).json({ message: 'QR Code not found or session not ready' });
        }
    } catch (error: any)
    {
        res.status(500).json({ message: error.message });
    }
});

router.post('/:id/start', async (req: AuthenticatedRequest, res: Response) => {
    try
    {
        const channel = await channelsService.getChannel(req.params.id);
        if (!channel) return res.status(404).json({ message: 'Channel not found' });

        await channelsService.startChannel(channel.name);
        res.json({ message: 'Channel started' });
    } catch (error: any)
    {
        res.status(500).json({ message: error.message });
    }
});

router.post('/:id/stop', async (req: AuthenticatedRequest, res: Response) => {
    try
    {
        const channel = await channelsService.getChannel(req.params.id);
        if (!channel) return res.status(404).json({ message: 'Channel not found' });

        await channelsService.stopChannel(channel.name);
        res.json({ message: 'Channel stopped' });
    } catch (error: any)
    {
        res.status(500).json({ message: error.message });
    }
});

router.post('/:id/restart', async (req: AuthenticatedRequest, res: Response) => {
    try
    {
        const channel = await channelsService.getChannel(req.params.id);
        if (!channel) return res.status(404).json({ message: 'Channel not found' });

        await channelsService.restartChannel(channel.name);
        res.json({ message: 'Channel restarted' });
    } catch (error: any)
    {
        res.status(500).json({ message: error.message });
    }
});

router.post('/:id/logout', async (req: Request, res: Response) => {
    try
    {
        await channelsService.logoutChannel(req.params.id);
        res.json({ success: true });
    } catch (error: any)
    {
        res.status(500).json({ message: error.message });
    }
});

router.post('/:id/sync', async (req: AuthenticatedRequest, res: Response) => {
    try
    {
        const tenantId = req.user.tenantId;
        const result = await inboxService.syncConversations(req.params.id, tenantId);
        res.json(result);
    } catch (error: any)
    {
        res.status(500).json({ message: error.message });
    }
});

router.delete('/:id', async (req: AuthenticatedRequest, res: Response) => {
    try
    {
        await channelsService.deleteChannel(req.params.id);
        res.json({ message: 'Channel deleted' });
    } catch (error: any)
    {
        res.status(500).json({ message: error.message });
    }
});

export const channelsRoutes = router;
