export interface GeminiResponse {
  response: string;
}

async function callAiProxy(prompt: string, systemInstruction: string) {
  const provider = localStorage.getItem("ai_provider") || "groq";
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
  const systemInstruction = `You are a helpful AI assistant. Answer the user's question directly and thoroughly.

Format your response using markdown:
- Use ### headings to organize sections
- Use **bold** for key terms
- Use bullet points or numbered lists where appropriate
- Separate sections with blank lines

Focus on providing accurate, useful information tailored to the user's specific question. Do NOT use generic corporate or enterprise templates. Answer naturally as if you're explaining to someone who wants to learn.

Respond ONLY with a JSON object containing a single "response" field with your markdown answer.`;

  return callAiProxy(prompt, systemInstruction);
}

export async function branchContext(parentPrompt: string, parentResponse: string, userQuery: string): Promise<GeminiResponse> {
  const systemInstruction = `You are a helpful AI assistant answering a follow-up question.

Previous context — the user asked: "${parentPrompt}"
Previous answer given was: "${parentResponse.substring(0, 500)}..."

New question from the user: "${userQuery}"

Answer this new question directly. Take the previous context into account if relevant, but focus on providing a complete answer to the new question.

Format your response using markdown with headings, bold terms, and lists as appropriate.

Respond ONLY with a JSON object containing a single "response" field with your markdown answer.`;

  return callAiProxy(userQuery, systemInstruction);
}

export async function mergeContexts(nodes: { prompt: string; response: string }[], guidelines?: string): Promise<GeminiResponse> {
  const systemInstruction = `You are a helpful AI assistant. Synthesize multiple related pieces of information into a coherent summary.

Contexts to synthesize:
${nodes.map((n, i) => `Context ${i + 1}:\nPrompt: ${n.prompt}\nResponse: ${n.response}`).join("\n\n")}

${guidelines ? `User guidelines for the synthesis:\n${guidelines}\n` : ""}

Provide a unified summary that:
1. Identifies common themes and connections
2. Highlights any differences or complementary information
3. Presents a clear combined overview

Use markdown formatting with headings, lists, and bold text.

Respond ONLY with a JSON object containing a single "response" field with your markdown answer.`;

  return callAiProxy("Synthesize the following contexts.", systemInstruction);
}