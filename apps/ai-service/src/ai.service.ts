import { UnifiedMessage } from '@libs/core';
import { GoogleGenerativeAI } from '@google/generative-ai';
import * as dotenv from 'dotenv';

dotenv.config();

import { AIConfigRepository } from '@libs/database';

export class AIService {
    private genAI: GoogleGenerativeAI;
    private model: any;
    private aiConfigRepo: AIConfigRepository;

    constructor() {
        const apiKey = process.env.GEMINI_API_KEY || '';
        if (!apiKey)
        {
            console.warn("⚠️ GEMINI_API_KEY is not set!");
        }
        this.genAI = new GoogleGenerativeAI(apiKey);
        this.aiConfigRepo = new AIConfigRepository();
    }

    async generateResponse(history: any[], userMessage: string, tenantId: string, aiConfigId?: string): Promise<{ text: string }> {
        try
        {
            // Fetch Config
            let config;
            if (aiConfigId)
            {
                config = await this.aiConfigRepo.findById(aiConfigId);
            } else
            {
                config = await this.aiConfigRepo.findByTenantId(tenantId);
            }

            let systemPrompt = "You are a helpful assistant.";
            if (config)
            {
                systemPrompt = `
                ROLE:
                ${config.persona}

                KNOWLEDGE BASE: 
                ${config.knowledgeBase}

                INSTRUCTIONS:
                If your response is long or contains multiple distinct thoughts, separate them with the tag [SPLIT]. This helps send the message in multiple bubbles.

                Now, reply to the new message using this persona.
                `;
            }

            const model = this.genAI.getGenerativeModel({
                model: "gemini-2.5-flash",
                systemInstruction: systemPrompt
            });

            const chat = model.startChat({
                history: history,
            });

            const result = await chat.sendMessage(userMessage);
            const msg = result.response.text();

            console.log({ msg });

            return {
                text: msg
            };

        } catch (error: any)
        {
            console.error("Error generating response:", error);
            return {
                text: "Maaf, saya sedang mengalami gangguan koneksi. (Fallback Response)"
            };
        }
    }
}
