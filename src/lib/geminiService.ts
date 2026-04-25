import { GoogleGenAI, Type } from "@google/genai";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

export interface RefinementDimension {
  id: string;
  name: string;
  question: string;
  options: string[];
  selection: string;
}

export interface PromptSession {
  id: string;
  name: string;
  seedIdea: string;
  dimensions: RefinementDimension[];
  suggestedVariants: string[];
  selectedVariant: string | null;
  generatedImageUrl: string | null;
  currentStepIndex: number;
  updatedAt: number;
  userId?: string;
  styleSettings: {
    artisticMovement: string;
    lightingScenario: string;
    cameraPerspective: string;
  };
}

export const DIMENSION_SEQUENCE = [
  "Subject Detail",
  "Artistic Style",
  "Lighting & Mood",
  "Composition",
  "Color Palette",
  "Background Context"
];

export async function analyzeIdea(seedIdea: string): Promise<RefinementDimension[]> {
  const response = await ai.models.generateContent({
    model: "gemini-3-flash-preview",
    contents: `You are an expert prompt engineer. Analyze this image idea: "${seedIdea}". 
    Create 5 varied refinement dimensions. Each dimension should explore a specific depth:
    1. Subject Details (Specific features, expressions, or textures)
    2. Style & Artist Influence (Art movements, specific medium, or lighting style)
    3. Cinematic Composition (Angle, lens effects, framing)
    4. Atmosphere & Palette (Emotions, lighting conditions, specific colors)
    5. Intricate Context (Background elements, weather, temporal setting)
    
    For each, provide a focused question and 3 creative, high-quality options.
    Return only valid JSON based on the schema.`,
    config: {
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          dimensions: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                name: { type: Type.STRING },
                question: { type: Type.STRING },
                options: { type: Type.ARRAY, items: { type: Type.STRING } }
              },
              required: ["id", "name", "question", "options"]
            }
          }
        },
        required: ["dimensions"]
      }
    }
  });

  const data = JSON.parse(response.text || "{}");
  return (data.dimensions || []).map((d: any) => ({ ...d, selection: "" }));
}

export async function generateVariations(originalPrompt: string): Promise<string[]> {
  const response = await ai.models.generateContent({
    model: "gemini-3-flash-preview",
    contents: `Generate 3 subtle variations of this image generation prompt. Keep the core subject and mood identical, but vary textures, lighting nuances, or background details slightly to give the user different perspectives of the same vision.
    Original Prompt: ${originalPrompt}
    
    Return as JSON: { variants: string[] }`,
    config: {
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          variants: {
            type: Type.ARRAY,
            items: { type: Type.STRING }
          }
        },
        required: ["variants"]
      }
    }
  });

  const data = JSON.parse(response.text || "{}");
  return data.variants || [];
}

export async function upscalePrompt(originalPrompt: string): Promise<string> {
  const response = await ai.models.generateContent({
    model: "gemini-3-flash-preview",
    contents: `Rewrite this image prompt to be extremely high-detail, focusing on complex textures, microscopic clarity, 8k resolution keywords, and professional photographic terminology to act as an "upscaled" version of the concept.
    Original Prompt: ${originalPrompt}
    
    Return as JSON: { upscaledPrompt: string }`,
    config: {
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          upscaledPrompt: { type: Type.STRING }
        },
        required: ["upscaledPrompt"]
      }
    }
  });

  const data = JSON.parse(response.text || "{}");
  return data.upscaledPrompt || originalPrompt;
}

export async function generatePromptVariants(session: PromptSession): Promise<string[]> {
  const confirmedData = session.dimensions
    .filter(d => d.selection)
    .map(d => `${d.name}: ${d.selection}`)
    .join(", ");

  const styleContext = `Style: ${session.styleSettings.artisticMovement}, Lighting: ${session.styleSettings.lightingScenario}, Perspective: ${session.styleSettings.cameraPerspective}`;

  const response = await ai.models.generateContent({
    model: "gemini-3-flash-preview",
    contents: `Based on the following image specifications, generate 3 distinct, high-quality image generation prompts.
    Seed Idea: ${session.seedIdea}
    Details: ${confirmedData}
    ${styleContext}
    
    Return as JSON: { variants: string[] }`,
    config: {
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          variants: {
            type: Type.ARRAY,
            items: { type: Type.STRING }
          }
        },
        required: ["variants"]
      }
    }
  });

  const data = JSON.parse(response.text || "{}");
  return data.variants || [];
}

export async function generateImage(prompt: string): Promise<string> {
  const response = await ai.models.generateContent({
    model: 'gemini-2.5-flash-image',
    contents: {
      parts: [{ text: prompt }],
    },
    config: {
      imageConfig: {
        aspectRatio: "1:1",
      },
    },
  });

  for (const part of response.candidates?.[0]?.content?.parts || []) {
    if (part.inlineData) {
      return `data:image/png;base64,${part.inlineData.data}`;
    }
  }
  throw new Error("Failed to generate image");
}
