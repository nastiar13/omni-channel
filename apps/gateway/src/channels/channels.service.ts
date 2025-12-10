import { ChannelRepository, IChannel } from '@libs/database';
import { ChannelType } from '@libs/core';
import axios from 'axios';

export class ChannelsService {
    private channelRepository: ChannelRepository;
    private wahaUrl = 'http://localhost:3000';
    private wahaApiKey = 'd05b50c1a54745e487716f0145c7dc31';

    constructor() {
        this.channelRepository = new ChannelRepository();
    }

    async createChannel(tenantId: string, data: { type: ChannelType; name: string; credentials: any; config?: any }) {
        const channel = await this.channelRepository.create({
            tenantId: tenantId as any,
            type: data.type,
            name: data.name,
            credentials: data.credentials,
            config: data.config || {},
            isActive: false // Default to false until scanned
        });

        if (data.type === ChannelType.WHATSAPP)
        {
            await this.startWahaSession(channel.name.toString());
        }

        return channel;
    }

    async getChannels(tenantId: string) {
        await this.syncChannelsStatus(tenantId);
        return this.channelRepository.findByTenantId(tenantId);
    }

    async syncChannelsStatus(tenantId: string) {
        try
        {
            const channels = await this.channelRepository.findByTenantId(tenantId);
            const whatsappChannels = channels.filter(c => c.type === ChannelType.WHATSAPP);

            if (whatsappChannels.length === 0) return;

            const response = await axios.get(`${this.wahaUrl}/api/sessions?all=true`, {
                headers: { 'X-Api-Key': this.wahaApiKey }
            });
            const sessions = response.data;

            for (const channel of whatsappChannels)
            {
                const session = sessions.find((s: any) => s.name === channel.name);
                if (session)
                {
                    const isActive = session.status === 'WORKING';
                    let phoneNumber = channel.phoneNumber;

                    if (isActive && !phoneNumber)
                    {
                        try
                        {
                            const meResponse = await axios.get(`${this.wahaUrl}/api/sessions/${encodeURIComponent(channel.name)}/me`, {
                                headers: { 'X-Api-Key': this.wahaApiKey }
                            });
                            phoneNumber = meResponse.data.id?.user || meResponse.data.id; // Adjust based on WAHA response
                        } catch (error)
                        {
                            console.error(`Failed to get me info for ${channel.name}`, error);
                        }
                    } else if (!isActive)
                    {
                        phoneNumber = undefined;
                    }

                    // Check for duplicate phone number
                    if (isActive && phoneNumber)
                    {
                        const duplicate = await this.channelRepository.findActiveByPhoneNumber(phoneNumber, channel._id.toString());

                        if (duplicate)
                        {
                            console.warn(`⚠️ Duplicate phone number detected! Channel ${channel.name} shares ${phoneNumber} with ${duplicate.name}. Stopping ${channel.name}...`);
                            await this.stopChannel(channel.name);
                            // Mark as stopped in DB immediately to prevent loop
                            await this.channelRepository.update(channel._id.toString(), {
                                isActive: false,
                                status: 'STOPPED',
                                phoneNumber: undefined // Clear phone number
                            });
                            continue; // Skip further updates for this channel
                        }
                    }

                    if (channel.isActive !== isActive || channel.status !== session.status || channel.phoneNumber !== phoneNumber)
                    {
                        await this.channelRepository.update(channel._id.toString(), {
                            isActive,
                            status: session.status,
                            phoneNumber
                        });
                    }
                } else
                {
                    // Session not found in WAHA, mark as inactive
                    if (channel.isActive || channel.status !== 'STOPPED')
                    {
                        await this.channelRepository.update(channel._id.toString(), {
                            isActive: false,
                            status: 'STOPPED'
                        });
                    }
                }
            }
        } catch (error)
        {
            console.error('Failed to sync channel status', error);
        }
    }

    async updateChannel(id: string, data: any) {
        // If name is being updated, check uniqueness
        if (data.name)
        {
            const existing = await this.channelRepository.findByName(data.name);
            if (existing && existing._id.toString() !== id)
            {
                throw new Error(`Channel name '${data.name}' is already taken.`);
            }
        }
        return this.channelRepository.update(id, data);
    }

    async getChannel(id: string) {
        return this.channelRepository.findById(id);
    }

    async startWahaSession(sessionName: string) {
        try
        {
            await axios.post(`${this.wahaUrl}/api/sessions`, {
                name: sessionName,
                config: {
                    proxy: null,
                    noweb: {
                        store: {
                            enabled: true,
                            fullSync: false
                        }
                    },
                    webhooks: [
                        {
                            url: `http://host.docker.internal:3001/webhook/waha`,
                            events: ["message", "session.status"]
                        }
                    ]
                }
            }, {
                headers: {
                    'X-Api-Key': this.wahaApiKey
                }
            });
        } catch (error: any)
        {
            console.error('Failed to start WAHA session', error.response?.data || error.message);
            // Ignore if session already exists
        }
    }

    async getQrCode(name: string) {
        try
        {
            const response = await axios.get(`${this.wahaUrl}/api/${encodeURIComponent(name)}/auth/qr`, {
                responseType: 'arraybuffer',
                headers: {
                    'X-Api-Key': this.wahaApiKey
                }
            });
            return `data:image/png;base64,${Buffer.from(response.data, 'binary').toString('base64')}`;
        } catch (error)
        {
            return null;
        }
    }

    async startChannel(name: string) {
        const channel = await this.channelRepository.findByName(name);
        if (!channel) throw new Error('Channel not found');

        try
        {
            await axios.post(`${this.wahaUrl}/api/sessions/${encodeURIComponent(name)}/start`, {}, {
                headers: { 'X-Api-Key': this.wahaApiKey }
            });

            // Poll for status and check duplicates
            let attempts = 0;
            while (attempts < 10)
            { // Wait up to 10 seconds
                await new Promise(resolve => setTimeout(resolve, 1000));
                attempts++;

                try
                {
                    const sessionResponse = await axios.get(`${this.wahaUrl}/api/sessions/${encodeURIComponent(name)}`, {
                        headers: { 'X-Api-Key': this.wahaApiKey }
                    });

                    if (sessionResponse.data.status === 'WORKING')
                    {
                        // Get Phone Number
                        const meResponse = await axios.get(`${this.wahaUrl}/api/sessions/${encodeURIComponent(name)}/me`, {
                            headers: { 'X-Api-Key': this.wahaApiKey }
                        });
                        const phoneNumber = meResponse.data.id?.user || meResponse.data.id;

                        if (phoneNumber)
                        {
                            const duplicate = await this.channelRepository.findActiveByPhoneNumber(phoneNumber, channel._id.toString());
                            if (duplicate)
                            {
                                await this.stopChannel(name);
                                console.log(`Duplicate phone number detected! Shares ${phoneNumber} with ${duplicate.name}.`);

                                throw new Error(`Duplicate phone number detected! Shares ${phoneNumber} with ${duplicate.name}.`);
                            }
                        }
                        return; // Success
                    }
                } catch (e: any)
                {
                    // Ignore errors during polling (session might not be ready)
                    throw new Error(e.message || 'Failed to start channel');
                }
            }
        } catch (error: any)
        {
            console.error('Failed to start channel', error.response?.data || error.message);
            throw new Error(error.message || 'Failed to start channel');
        }
    }

    async stopChannel(name: string) {
        try
        {
            await axios.post(`${this.wahaUrl}/api/sessions/${encodeURIComponent(name)}/stop`, {}, {
                headers: { 'X-Api-Key': this.wahaApiKey }
            });
        } catch (error: any)
        {
            console.error('Failed to stop channel', error.response?.data || error.message);
            throw new Error('Failed to stop channel');
        }
    }

    async restartChannel(name: string) {
        try
        {
            // Try to use the restart endpoint if available, otherwise stop and start
            // WAHA might not have a direct restart for all engines, but let's try stop then start logic if specific endpoint fails or just use stop/start sequence
            // Actually WAHA has /api/sessions/{name}/restart usually? Let's assume no direct restart endpoint for now and do stop -> start to be safe or check docs.
            // But wait, user asked for restart. Let's try to just stop and start.

            try
            {
                await this.stopChannel(name);
            } catch (e)
            {
                // Ignore stop error (e.g. if already stopped)
            }
            await new Promise(resolve => setTimeout(resolve, 1000)); // Wait a bit
            await this.startChannel(name);

        } catch (error: any)
        {
            console.error('Failed to restart channel', error.response?.data || error.message);
            throw new Error('Failed to restart channel');
        }
    }

    async logoutChannel(name: string) {
        try
        {
            await axios.post(`${this.wahaUrl}/api/sessions/${encodeURIComponent(name)}/logout`, {}, {
                headers: { 'X-Api-Key': this.wahaApiKey }
            });
        } catch (error: any)
        {
            console.error('Failed to logout channel', error.response?.data || error.message);
            throw new Error('Failed to logout channel');
        }
    }

    async deleteChannel(id: string) {
        const channel = await this.channelRepository.findById(id);
        if (!channel) throw new Error('Channel not found');

        try
        {
            // Try to logout/delete session from WAHA
            await axios.post(`${this.wahaUrl}/api/sessions/${encodeURIComponent(channel.name)}/logout`, {}, {
                headers: { 'X-Api-Key': this.wahaApiKey }
            });
            // Also try to delete the session configuration if logout doesn't remove it entirely (depends on WAHA version, but logout is usually safer)
            // For now, logout is sufficient to stop it. If we want to fully remove config, we might need DELETE /api/sessions/{name}
            await axios.delete(`${this.wahaUrl}/api/sessions/${encodeURIComponent(channel.name)}`, {
                headers: { 'X-Api-Key': this.wahaApiKey }
            });

        } catch (error: any)
        {
            console.error('Failed to delete WAHA session', error.response?.data || error.message);
            // Continue to delete from DB even if WAHA fails (maybe session didn't exist)
        }

        await this.channelRepository.delete(id);
    }
}
