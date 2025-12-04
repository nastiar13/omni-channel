import { UnifiedMessage } from '@libs/core';
import { GoogleGenerativeAI } from '@google/generative-ai';
import * as fs from 'fs';
import * as path from 'path';
import * as dotenv from 'dotenv';

dotenv.config();

// Product Data (Hardcoded as per legacy)
const productData = [
    { id: "A001", name: "Kaos Oversized Basic - Hitam", price: 95000, stock: "Ready" },
    { id: "A002", name: "Kaos DryFit Sport - Abu", price: 120000, stock: "Ready" },
    { id: "A003", name: "Kaos Polos Cotton Combed 30s - Putih", price: 85000, stock: "Habis" },
    { id: "B001", name: "Kemeja Slim Fit Polos - Hitam", price: 175000, stock: "Ready" },
    { id: "B002", name: "Kemeja Flanel Kotak - Merah Navy", price: 165000, stock: "Ready" },
    { id: "B003", name: "Kemeja Linen Lengan Pendek - Cream", price: 160000, stock: "Ready" },
    { id: "C001", name: "Hoodie Premium Fleece - Hitam", price: 210000, stock: "Ready" },
    { id: "C002", name: "Sweater Oversize - Grey", price: 180000, stock: "Limited" },
    { id: "C003", name: "Jacket Varsity Unisex - Black White", price: 250000, stock: "Ready" },
    { id: "D001", name: "Dress Midi Casual - Merah", price: 195000, stock: "Ready" },
    { id: "D002", name: "Dress Floral Rayon - Biru", price: 185000, stock: "Habis" },
    { id: "D003", name: "Mini Dress Elegant - Hitam", price: 230000, stock: "Ready" },
    { id: "E001", name: "Celana Jeans Slim Fit - Dark Blue", price: 200000, stock: "Ready" },
    { id: "E002", name: "Celana Chino Stretch - Khaki", price: 175000, stock: "Ready" },
    { id: "E003", name: "Celana Jogger Training - Hitam", price: 150000, stock: "Limited" },
    { id: "F001", name: "Outer Cardigan Rajut - Cream", price: 160000, stock: "Ready" },
    { id: "F002", name: "Blazer Casual Wanita - Hitam", price: 230000, stock: "Ready" },
    { id: "G001", name: "Hijab Pashmina Ceruty - Mocca", price: 45000, stock: "Ready" },
    { id: "G002", name: "Hijab Segiempat Motif - Biru Pink", price: 55000, stock: "Ready" }
];

export class AIService {
    private genAI: GoogleGenerativeAI;
    private model: any;
    private chatSessions: Map<string, any[]>;
    private systemPrompt: string;

    constructor() {
        const apiKey = process.env.GEMINI_API_KEY || '';
        if (!apiKey)
        {
            console.warn("⚠️ GEMINI_API_KEY is not set!");
        }
        this.genAI = new GoogleGenerativeAI(apiKey);
        this.chatSessions = new Map();

        // Load Persona
        try
        {
            const personaPath = path.join(__dirname, 'data', 'sales_persona.txt');
            const salesHistory = fs.readFileSync(personaPath, 'utf8');

            this.systemPrompt = `
            ROLE:
            You are a sales representative for Uniqlo. 
            You must imitate the speaking style, tone, and vocabulary of the "Salesperson" in the examples below EXACTLY.

            RULES:
            1. Pay attention to how the Salesperson greets (formal vs informal).
            2. Pay attention to how the Salesperson negotiates prices.
            3. Use the same slang/emojis (e.g., "gan", "kak", "bos", "🙏").
            4. If the User asks about a specific product price, look at the HISTORY to see how we usually price it.
            5. IMPORTANT: If your response is long or contains multiple distinct thoughts, separate them with the tag [SPLIT]. 
               Example: "Halo kak! [SPLIT] Barang ini ready ya. [SPLIT] Mau pesen berapa?"

            === START OF HISTORY (LEARNING MATERIAL) ===
            ${salesHistory}
            === END OF HISTORY ===

            KNOWLEDGE BASE (Product List):
            ${JSON.stringify(productData)}

            Now, reply to the new message using this persona.
            `;
        } catch (e)
        {
            console.error("Error loading persona:", e);
            this.systemPrompt = "You are a helpful assistant.";
        }
    }

    getHistory(chatId: string) {
        return this.chatSessions.get(chatId) || [];
    }

    setHistory(chatId: string, history: any[]) {
        this.chatSessions.set(chatId, history);
    }

    async generateResponse(history: any[], userMessage: string): Promise<{ text: string, newHistory: any[] }> {
        try
        {
            const model = this.genAI.getGenerativeModel({
                model: "gemini-2.0-flash",
                systemInstruction: this.systemPrompt
            });

            const chat = model.startChat({
                history: history,
            });

            const result = await chat.sendMessage(userMessage);
            const msg = result.response.text();

            console.log({ msg });

            const newHistory = await chat.getHistory();
            // Keep only last 20 messages
            const trimmedHistory = newHistory.slice(-20);

            return {
                text: msg,
                newHistory: trimmedHistory
            };

        } catch (error: any)
        {
            console.error("Error generating response:", error);
            // Fallback for testing if API fails
            return {
                text: "Maaf, saya sedang mengalami gangguan koneksi. (Fallback Response)",
                newHistory: history
            };
        }
    }
}
