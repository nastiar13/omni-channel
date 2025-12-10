import express from 'express';
import bodyParser from 'body-parser';
import { WahaAdapter } from '../../connectors/waha/src/waha.adapter';
import { RouterService } from '../../message-router/src/router.service';
import * as dotenv from 'dotenv';

import { connectDatabase, ChannelRepository } from '@libs/database';
import { authRoutes } from './auth/auth.controller';
import { channelsRoutes } from './channels/channels.controller';
import { inboxRoutes } from './inbox/inbox.controller';
import { InboxService } from './inbox/inbox.service';
import cors from 'cors';

dotenv.config();

const app = express();
const port = process.env.PORT || 3001;

// Connect to Database
connectDatabase();

import { aiConfigRoutes } from './ai-config/ai-config.controller';
import { knowledgeBaseRoutes } from './knowledge-base/knowledge-base.controller';

app.use(cors());
app.use(bodyParser.json());
app.use('/auth', authRoutes);
app.use('/channels', channelsRoutes);
app.use('/inbox', inboxRoutes);
app.use('/ai-config', aiConfigRoutes);
app.use('/knowledge-base', knowledgeBaseRoutes);

const wahaAdapter = new WahaAdapter();
const routerService = new RouterService();
const inboxService = new InboxService();
const channelRepo = new ChannelRepository();

// Start Workers
import { SyncWorker } from './inbox/sync.worker';
const syncWorker = new SyncWorker();
syncWorker.start();

app.post('/webhook/waha', async (req, res) => {
    console.log('Received WAHA webhook');
    try
    {
        const sessionName = req.body.session;
        if (!sessionName)
        {
            console.log('Ignored webhook without session');
            return res.status(200).send('Ignored');
        }

        const channel = await channelRepo.findByName(sessionName);
        if (!channel)
        {
            console.log(`Ignored webhook for unknown session: ${sessionName}`);
            return res.status(200).send('Ignored');
        }

        const channelConfig = {
            tenantId: channel.tenantId.toString(),
            channelId: channel._id.toString(),
            config: {
                baseUrl: process.env.WAHA_URL || 'http://localhost:3000'
            }
        };

        const unifiedMessage = await wahaAdapter.normalize(req.body, channelConfig);

        if (unifiedMessage)
        {
            // Save to Inbox
            await inboxService.handleIncomingMessage(unifiedMessage);

            // Async processing (AI)
            routerService.routeMessage(unifiedMessage).catch(err => console.error('Error routing message:', err));
            res.status(200).send('OK');
        } else
        {
            console.log('Ignored non-message payload');
            res.status(200).send('Ignored');
        }
    } catch (error)
    {
        console.error('Error processing webhook:', error);
        res.status(500).send('Error');
    }
});

// Mock endpoint to receive outgoing messages (simulating WAHA server)
app.post('/api/sendText', (req, res) => {
    console.log('>>> MOCK WAHA RECEIVED OUTGOING MESSAGE:', req.body);
    res.json({ id: 'msg_' + Date.now(), status: 'sent' });
});

app.post('/api/:session/presence', (req, res) => {
    console.log(`>>> MOCK WAHA PRESENCE: ${req.body.presence}`);
    res.json({ success: true });
});

app.post('/api/startTyping', (req, res) => {
    console.log(`>>> MOCK WAHA START TYPING: ${req.body.chatId}`);
    res.json({ success: true });
});

app.post('/api/stopTyping', (req, res) => {
    console.log(`>>> MOCK WAHA STOP TYPING: ${req.body.chatId}`);
    res.json({ success: true });
});

app.post('/api/:session/chats/:chatId/messages/read', (req, res) => {
    console.log(`>>> MOCK WAHA READ MESSAGES: ${req.params.chatId}`);
    res.json({ success: true });
});

app.listen(port, () => {
    console.log(`Gateway listening at http://localhost:${port}`);
});
