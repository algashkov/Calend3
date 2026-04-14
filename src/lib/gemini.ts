import { GoogleGenAI } from "@google/genai";

const ILLUSTRATION_STYLES = [
  "Minimalist geometric vector with bold primary colors",
  "Soft pastel gradient vector with organic fluid shapes",
  "Bauhaus-inspired constructivist style with thick lines and grid elements",
  "Cyberpunk neon vector with high contrast and sharp edges",
  "Vintage 1950s travel poster style with textured grain",
  "Swiss International Style: clean, objective, with sans-serif typography focus",
  "Japanese woodblock print (Ukiyo-e) reimagined as modern vector art",
  "Memphis Group style: playful patterns, squiggly lines, and vibrant pastels",
  "Brutalist design: raw, unpolished, heavy shapes and monochromatic tones",
  "Art Deco vector: elegant symmetry, gold accents, and streamlined forms",
  "Flat design 2.0: subtle shadows, depth, and vibrant modern colors",
  "Line art illustration: intricate single-weight lines on a solid background",
  "Paper-cut effect vector: layered shapes with soft drop shadows for depth",
  "Isometric 3D vector: technical, clean, and architecturally precise",
  "Pop Art style: Ben-Day dots, high saturation, and comic-book aesthetic",
  "Surrealist dreamscape: melting forms and impossible geometry in vector",
  "Scandinavian folk art: symmetrical floral patterns and muted earthy tones",
  "Mid-century modern: abstract shapes, avocado greens, and mustard yellows",
  "Futuristic holographic style: iridescent gradients and translucent layers",
  "Low-poly geometric art: faceted surfaces and sharp triangular fragments",
  "Botanical line drawing: elegant, thin-line floral and leaf patterns",
  "Abstract expressionist vector: energetic splashes and non-representational forms",
  "Stained glass mosaic style: fragmented colors separated by dark outlines",
  "Retro-futurism: 1980s grid floors, chrome textures, and sunset gradients",
  "Minimalist charcoal sketch reimagined as a clean vector",
  "Op Art: black and white optical illusions and rhythmic patterns",
  "Gothic noir: high-shadow, dramatic lighting, and sharp silhouettes",
  "Whimsical storybook style: soft edges, playful proportions, and warm light",
  "Technological schematic style: blueprints, thin lines, and data points",
  "Organic clay-morphism: soft, rounded, 3D-like inflated vector shapes",
  "Modern stained wood inlay style: natural textures and geometric marquetry"
];

export interface TypographyPlan {
  parts: { text: string, type: 'normal' | 'accent' | 'small' }[];
  alignment: 'left' | 'center' | 'right';
}

export async function enhancePrompt(
  description: string, 
  phrase: string,
  dayIndex: number = 0, 
  moodboardStyle?: string, 
  palette?: string,
  referenceImageData?: string,
  specificStylePrompt?: string // The pre-analyzed style prompt for the reference image
): Promise<{ enhancedPrompt: string, typographyPlan: TypographyPlan }> {
  const apiKey = (window as any).process?.env?.API_KEY || process.env.GEMINI_API_KEY || "";
  const ai = new GoogleGenAI({ apiKey });

  const selectedStyle = ILLUSTRATION_STYLES[dayIndex % ILLUSTRATION_STYLES.length];

  try {
    const parts: any[] = [{
      text: `You are an expert art director. Your goal is to combine a specific artistic style with a subject to create a perfect image generation prompt.
      
      Create a modern editorial-style illustration based on this concept: ${description}.

      Use the attached reference image as the primary visual style reference:
      - inherit composition language
      - inherit brushwork / vector rhythm
      - inherit abstraction level
      - inherit proportions and exaggeration style
      - inherit typography-free clean illustration look
      ${specificStylePrompt ? `- TECHNICAL STYLE CONTEXT: ${specificStylePrompt}` : ''}

      Important:
      - keep ONLY the illustration, no borders, no calendar page, no text
      - white or transparent clean background unless the concept requires atmosphere
      - make the metaphor bold, smart, joyful, and optimistic
      - the mood must be positive, vibrant, and emotionally warm
      - keep it suitable for a premium tear-off daily calendar
      - slightly surreal, memorable, visually intelligent
      - avoid childish cartoon look
      - use elegant modern shapes and confident forms
      - preserve the emotional idea from the concept, not literal realism
      - COLOR PALETTE: Apply this palette: ${palette || "Natural and sophisticated"}. STRICTLY AVOID dark, gloomy, muddy, or depressing colors. Use bright, clean, and uplifting tones.
      - COMPOSITION: The illustration must be a FULL-PAGE, FULL-BLEED composition. It should fill the entire frame.
      - LAYOUT: While the illustration fills the page, ensure there is a clean, minimalist area (negative space) within the artwork where text can be overlaid later.

      TASK 2: TYPOGRAPHY PLAN (FOR FIGMA)
      Create a typography plan for the slogan: "${phrase}".
      
      Return JSON:
      {
        "enhancedPrompt": "detailed description for image generation, starting with 'A clean vector illustration...', strictly following the master prompt instructions and ref style, emphasizing NO TEXT, NO LETTERS, NO WORDS, purely graphic and visual",
        "typographyPlan": {
          "parts": [{ "text": "word", "type": "normal" | "accent" | "small" }],
          "alignment": "left" | "center" | "right"
        }
      }`
    }];

    if (referenceImageData) {
      const base64Data = referenceImageData.includes(',') 
        ? referenceImageData.split(',')[1] 
        : referenceImageData;
        
      parts.push({
        inlineData: {
          data: base64Data,
          mimeType: "image/jpeg"
        }
      });
    }

    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview", // Using Gemini 3 for prompt enhancement
      config: {
        responseMimeType: "application/json",
      },
      contents: [{
        role: "user",
        parts
      }]
    });

    // Defensive check for response text
    let resultText = "";
    try {
      resultText = typeof (response as any).text === 'function' 
        ? await (response as any).text() 
        : (response as any).text || "";
    } catch (e) {
      console.warn("Failed to get response text directly, trying response.response.text()", e);
      resultText = await (response as any).response?.text() || "";
    }

    let result: any = {};
    try {
      result = JSON.parse(resultText || "{}");
    } catch (e) {
      console.error("Failed to parse Gemini response as JSON:", resultText);
      // Fallback to original description if parsing fails
      result = { enhancedPrompt: description };
    }
    return {
      enhancedPrompt: result.enhancedPrompt || description,
      typographyPlan: result.typographyPlan || { parts: [{ text: phrase, type: 'normal' }], alignment: 'center' }
    };
  } catch (error: any) {
    if (error.message?.includes('spending cap') || error.status === 429) {
      throw new Error("Monthly spending cap reached in AI Studio. Please visit https://ai.studio/spend to increase your limit or check your billing.");
    }
    console.error("Error enhancing prompt:", error);
    return {
      enhancedPrompt: description,
      typographyPlan: { parts: [{ text: phrase, type: 'normal' }], alignment: 'center' }
    };
  }
}

export async function analyzeMoodboard(images: { data: string, mimeType: string }[]): Promise<string[]> {
  const apiKey = (window as any).process?.env?.API_KEY || process.env.GEMINI_API_KEY || "";
  const ai = new GoogleGenAI({ apiKey });

  const analyzeSingleImage = async (img: { data: string, mimeType: string }) => {
    try {
      const response = await ai.models.generateContent({
        model: "gemini-3-flash-preview",
        contents: [{
          role: "user",
          parts: [
            { text: `Analyze this image. Write a "Technical Style Prompt" that would allow an AI to recreate this exact visual style. 
            Focus on:
            - Technical execution (Vector, flat design, line art, etc.)
            - Line characteristics (weight, taper, color)
            - Shape language (geometric, organic, sharp, rounded)
            - Shading/Coloring technique (flat, grain, gradient, cel-shaded)
            - Explicitly state it is NOT photorealistic.
            - IMPORTANT: Ignore any text, numbers, or characters present in this reference image. Do NOT include instructions to generate text in the style prompt.
            
            Return ONLY the prompt string.` },
            {
              inlineData: {
                data: img.data,
                mimeType: img.mimeType
              }
            }
          ]
        }]
      });
      
      let resultText = "";
      try {
        resultText = typeof (response as any).text === 'function' 
          ? await (response as any).text() 
          : (response as any).text || "";
      } catch (e) {
        resultText = await (response as any).response?.text() || "";
      }
      return resultText.trim();
    } catch (error) {
      console.error("Error analyzing single image:", error);
      return "";
    }
  };

  // Process in parallel with concurrency limit
  const concurrencyLimit = 5;
  const results: string[] = [];
  for (let i = 0; i < images.length; i += concurrencyLimit) {
    const batch = images.slice(i, i + concurrencyLimit);
    const batchResults = await Promise.all(batch.map(img => analyzeSingleImage(img)));
    results.push(...batchResults);
  }
  return results;
}

export async function discoverNewStyles(searchContext?: string): Promise<{ name: string, description: string, stylePrompt: string }[]> {
  const apiKey = (window as any).process?.env?.API_KEY || process.env.GEMINI_API_KEY || "";
  const ai = new GoogleGenAI({ apiKey });

  try {
    const response = await ai.models.generateContent({
      model: "gemini-3-flash-preview",
      config: {
        responseMimeType: "application/json",
      },
      contents: [{
        role: "user",
        parts: [{
          text: `You are a trend-scouting art director. Based on current global design trends ${searchContext ? `and this context: ${searchContext}` : ''}, identify 4 unique and distinct artistic illustration styles that would be perfect for a premium 2025 daily calendar.
          
          For each style, provide:
          1. A catchy Name (e.g., "Neo-Brutalist Vector")
          2. A brief Description (1 sentence)
          3. A "Technical Style Prompt" for an image generator (focused on execution, line work, color theory, and shape language).
          
          Return JSON:
          {
            "styles": [
              { "name": "...", "description": "...", "stylePrompt": "..." }
            ]
          }`
        }]
      }]
    });

    let resultText = "";
    try {
      resultText = typeof (response as any).text === 'function' 
        ? await (response as any).text() 
        : (response as any).text || "";
    } catch (e) {
      resultText = await (response as any).response?.text() || "";
    }

    const result = JSON.parse(resultText || '{"styles": []}');
    return result.styles || [];
  } catch (error) {
    console.error("Error discovering styles:", error);
    return [];
  }
}
export async function generateCalendarImage(prompt: string, modelName: string = 'gemini-3.1-flash-image-preview') {
  // Create instance right before call to use the latest selected API key
  const apiKey = (window as any).process?.env?.API_KEY || process.env.GEMINI_API_KEY || "";
  const ai = new GoogleGenAI({ apiKey });

  try {
    // Append a strong negative constraint and quality keywords
    const finalPrompt = `${prompt}. High resolution, 4k, highly detailed vector art. (Strictly NO text, NO letters, NO words, NO characters, NO signatures, NO numbers. Purely visual vector illustration. STRICTLY NO dark or gloomy colors. Use bright and optimistic tones.)`;
    
    const response = await ai.models.generateContent({
      model: modelName,
      contents: {
        parts: [{ text: finalPrompt }]
      },
      config: {
        imageConfig: {
          aspectRatio: "2:3",
        },
      },
    });

    if (!response) {
      throw new Error("Empty response from Gemini. Please try again.");
    }

    if (response.candidates?.[0]?.content?.parts) {
      for (const part of response.candidates[0].content.parts) {
        if (part.inlineData) {
          return `data:image/png;base64,${part.inlineData.data}`;
        }
      }
    }

    // Diagnostic logging and specific error handling
    const candidate = response.candidates?.[0];
    if (candidate) {
      if (candidate.finishReason === 'SAFETY') {
        throw new Error("Image generation blocked by safety filters. The prompt might be too sensitive or contain restricted content.");
      }
      
      const textPart = candidate.content?.parts?.find(p => p.text);
      if (textPart) {
        throw new Error(`Gemini returned text instead of an image: ${textPart.text}`);
      }

      if (candidate.finishReason) {
        throw new Error(`Image generation failed with reason: ${candidate.finishReason}`);
      }
    }

    console.error("Unexpected Gemini Response Structure:", JSON.stringify(response, null, 2));
    throw new Error("No image data returned from Gemini. This could be due to a temporary service issue or an unsupported prompt.");
  } catch (error: any) {
    // Handle Spending Cap / Quota (429)
    if (error.message?.includes('spending cap') || error.status === 429 || error.code === 429) {
      throw new Error("Monthly spending cap reached in AI Studio. Please visit https://ai.studio/spend to increase your limit or check your billing.");
    }

    // Handle Permission Denied (403)
    if (error.message?.includes('permission denied') || error.status === 403 || error.code === 403) {
      if (modelName === 'gemini-3.1-flash-image-preview') {
        console.warn('Nano Banana 2 (3.1) access denied. Falling back to Nano Banana 1 (2.5)...');
        return generateCalendarImage(prompt, 'gemini-2.5-flash-image');
      }
      throw new Error("Gemini API Permission Denied. To use high-quality image models like Nano Banana 2, please add your own API Key in the Settings menu (top right).");
    }

    console.error("Error in generateCalendarImage:", error);
    throw error;
  }
}
