import { UnifiedMessage } from '@libs/core';
import { GoogleGenerativeAI } from '@google/generative-ai';
import { GoogleGenAI } from '@google/genai';
import * as dotenv from 'dotenv';
import { KnowledgeBaseService } from '@libs/knowledge-base';

dotenv.config();

import { AIConfigRepository } from '@libs/database';

export class AIService {
    private genAI: GoogleGenerativeAI;
    private googleGenAI: GoogleGenAI;
    private model: any;
    private aiConfigRepo: AIConfigRepository;
    private knowledgeBaseService: KnowledgeBaseService;

    constructor() {
        const apiKey = process.env.GEMINI_API_KEY || '';
        if (!apiKey)
        {
            console.warn("⚠️ GEMINI_API_KEY is not set!");
        }
        this.genAI = new GoogleGenerativeAI(apiKey);
        this.googleGenAI = new GoogleGenAI({ apiKey });
        this.aiConfigRepo = new AIConfigRepository();
        this.knowledgeBaseService = new KnowledgeBaseService();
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

            // RAG Retrieval
            let contextString = "";
            try
            {
                // Convert ObjectId array to string array if present
                const sourceIds = config?.knowledgeSources?.map((id: any) => id.toString()) || [];

                const relevantContext = await this.knowledgeBaseService.retrieveContext(userMessage, 3, sourceIds);
                contextString = relevantContext.join('\n\n');
                console.log({
                    relevantContext,
                    contextString,
                    usedSources: sourceIds
                });

            } catch (err)
            {
                console.error("Failed to retrieve context:", err);
            }

            let systemPrompt = "You are a helpful assistant.";
            if (config)
            {
                systemPrompt = `
                ROLE:
                ${config.persona}

                KNOWLEDGE BASE (General): 
                ${config.knowledgeBase}

                RETRIEVED CONTEXT (Relevant to current query):
                ${contextString}

                INSTRUCTIONS:
                1. If your response is long or contains multiple distinct thoughts, separate them with the tag [SPLIT]. This helps send the message in multiple bubbles.
                2. Use the RETRIEVED CONTEXT to answer the user's question.
                3. **IMPORTANT**: Do NOT list raw product codes (e.g., A001, B002) or internal IDs unless the user specifically asks for them.
                4. Instead of dumping lists, summarize the available products naturally (e.g., "We have T-shirts, Shirts, and Hoodies").
                5. Be helpful, friendly, and conversational.
                
                Now, reply to the new message using this persona.
                `;
            }

            const modelName = config?.modelName || "gemini-2.5-flash-lite";

            console.log("DEBUG AI SERVICE:", {
                modelName,
                persona: config?.persona,
                kbLength: config?.knowledgeBase?.length,
                contextLength: contextString.length
            });

            // Handling Gemma 3 with new SDK
            if (['gemma-3-27b-it', 'gemini-1.5-flash-latest', 'gemini-1.5-pro-latest'].includes(modelName))
            {
                try
                {
                    // Convert history format if needed (Gemma 3 might need strictly 'user'/'model')
                    // Standard V1beta history: { role: 'user'|'model', parts: [{ text: '...' }] }
                    // New SDK V2/V1beta usually accepts similar or simplified content.
                    // IMPORTANT: System prompt in new SDK can be prepended or passed in config.
                    // For simple chat completion:

                    // Construct full prompt with history manually if needed, 
                    // OR use chats.create if supported. The user snippet used `generateContent`.
                    // Let's assume stateless `generateContent` for now or try to use `chats`.
                    // Checking documentation for @google/genai...
                    // Start with simple generateContent context window approach:

                    const contents = [
                        {
                            role: 'user', parts: [{
                                text: `You are a helpful, fluent, polished assistant with a style similar 
                            to Gemini 2.5 Flash. Write clearly, concisely, and intelligently.
                            Use structured formatting, avoid rambling, and sound human.` }]
                        },
                        { role: 'user', parts: [{ text: systemPrompt }] },
                        ...history.map(h => ({
                            role: h.role,
                            parts: h.parts
                        })),
                        { role: 'user', parts: [{ text: userMessage }] }
                    ];


                    const response = await this.googleGenAI.models.generateContent({
                        model: modelName,
                        contents: contents,
                        config: {
                            temperature: 0.7,
                            topP: 0.9,
                            topK: 40,
                            maxOutputTokens: 2048,
                            // systemInstruction: `
                            // You are a helpful, fluent, polished assistant with a style similar 
                            // to Gemini 2.5 Flash. Write clearly, concisely, and intelligently.
                            // Use structured formatting, avoid rambling, and sound human.
                            // `
                        }
                    });

                    const msg = response?.text || "";
                    console.log({ msg });
                    return { text: msg };

                } catch (err: any)
                {
                    console.error("Error using Gemma 3 SDK:", err);
                    throw err;
                }
            }

            // Existing Logic for Gemini Models
            const model = this.genAI.getGenerativeModel({
                model: modelName,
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
                text: "Maaf, mohon ditunggu sebentar ya"
            };
        }
    }
}
