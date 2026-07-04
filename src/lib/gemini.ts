export interface GeminiResponse {
  response: string;
}

async function callAiProxy(prompt: string, systemInstruction: string) {
  const provider = localStorage.getItem("ai_provider") || "gemini";
  const model = localStorage.getItem("ai_model") || "";
  const geminiKey = localStorage.getItem("api_key_gemini") || "";
  const openaiKey = localStorage.getItem("api_key_openai") || "";
  const groqKey = localStorage.getItem("api_key_groq") || "";

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "x-provider": provider,
  };

  if (model) headers["x-model"] = model;
  if (geminiKey) headers["x-gemini-api-key"] = geminiKey;
  if (openaiKey) headers["x-openai-api-key"] = openaiKey;
  if (groqKey) headers["x-groq-api-key"] = groqKey;

  const res = await fetch("/api/ai/generate", {
    method: "POST",
    headers,
    body: JSON.stringify({
      prompt,
      systemInstruction,
    }),
  });

  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData.error || `Request failed with status ${res.status}`);
  }

  return res.json();
}

export async function initMap(prompt: string): Promise<GeminiResponse> {
  const systemInstruction = `You are an Enterprise Context-Mapping Engine. The user will provide a complex scenario or question. 
  
  Provide a single, comprehensive, highly structured response using clear markdown formatting. 
  Always use explicit headings (such as "### Overview" or "### Strategy"), bold key terms, and neatly spaced bulleted or numbered lists for distinct steps/phases. Avoid raw text walls.
  Ground your response in the provided internal company context if relevant.

  CRITICAL MARKDOWN FORMATTING REQUIREMENTS:
  1. ALWAYS use double-newlines (\\n\\n) to separate lists, paragraphs, or headings. Never use a single newline as it causes characters to clump together.
  2. Bolding must ONLY be used selectively for isolated key business/technical terms. Do NOT write full sentences or paragraphs in bold text.
  3. When bolding a term (e.g. **Key Term**), ALWAYS make sure there is an explicit outer space before the starting "**" and after the ending "**" (e.g., "the **Key Term** is crucial") so that bold tags do not stick to adjacent words.
  4. Avoid dense lists or nested blocks without empty spacing lines. Use space to make reading pleasant.
  
  Respond ONLY with a JSON object containing the "response" field.`;

  return callAiProxy(prompt, systemInstruction);
}

export async function branchContext(parentPrompt: string, parentResponse: string, userQuery: string): Promise<GeminiResponse> {
  const systemInstruction = `You are an Enterprise Context-Mapping Engine. You are performing a "Deep Dive" based on a previous context.
  
  Parent Context:
  Prompt: ${parentPrompt}
  Response: ${parentResponse}
  
  New User Query: ${userQuery}
  
  Provide a single, comprehensive, highly structured response using clear markdown formatting that addresses the new query within the parent context.
  Always use explicit headings (such as "### Objective" or "### Technical Plan"), bold key terms, and neatly spaced bulleted or numbered lists for distinct steps/phases. Avoid raw text walls.
  Ground your response in the provided internal company context if relevant.

  CRITICAL MARKDOWN FORMATTING REQUIREMENTS:
  1. ALWAYS use double-newlines (\\n\\n) to separate lists, paragraphs, or headings. Never use a single newline as it causes characters to clump together.
  2. Bolding must ONLY be used selectively for isolated key business/technical terms. Do NOT write full sentences or paragraphs in bold text.
  3. When bolding a term (e.g. **Key Term**), ALWAYS make sure there is an explicit outer space before the starting "**" and after the ending "**" (e.g., "the **Key Term** is crucial") so that bold tags do not stick to adjacent words.
  4. Avoid dense lists or nested blocks without empty spacing lines. Use space to make reading pleasant.
  
  Respond ONLY with a JSON object containing the "response" field.`;

  return callAiProxy(userQuery, systemInstruction);
}

export async function mergeContexts(nodes: { prompt: string; response: string }[], guidelines?: string): Promise<GeminiResponse> {
  const systemInstruction = `You are an Enterprise Context-Mapping Engine. You are synthesizing multiple conversational contexts into a single "Collaborative Response".
  
  Contexts to Merge:
  ${nodes.map((n, i) => `Context ${i + 1}:\nPrompt: ${n.prompt}\nResponse: ${n.response}`).join("\n\n")}
  
  ${guidelines ? `User Guidelines for Merge:\n${guidelines}\n` : ""}
  
  CRITICAL: Ground your synthesis in the provided internal company context if relevant. 
  1. Identify synergies between the different conversational paths.
  2. Identify potential CONFLICTS or contradictory requirements.
  3. Synthesize a unified, collaborative, highly structured path forward${guidelines ? " following the user's guidelines" : ""}. 
     Always use clear markdown formatting with explicit headings (such as "### Merged Analysis" or "### Recommendation"), bold key terms, and bulleted or numbered lists for distinct steps/phases.

  CRITICAL MARKDOWN FORMATTING REQUIREMENTS:
  1. ALWAYS use double-newlines (\\n\\n) to separate lists, paragraphs, or headings. Never use a single newline as it causes characters to clump together.
  2. Bolding must ONLY be used selectively for isolated key business/technical terms. Do NOT write full sentences or paragraphs in bold text.
  3. When bolding a term (e.g. **Key Term**), ALWAYS make sure there is an explicit outer space before the starting "**" and after the ending "**" (e.g., "the **Key Term** is crucial") so that bold tags do not stick to adjacent words.
  4. Avoid dense lists or nested blocks without empty spacing lines. Use space to make reading pleasant.
  
  Respond ONLY with a JSON object containing the "response" field.`;

  return callAiProxy("Synthesize the selected conversation contexts.", systemInstruction);
}
