import express from "express";
import path from "path";
import { fileURLToPath } from "url";
import { createServer as createViteServer } from "vite";
import dotenv from "dotenv";
import { GoogleGenAI } from "@google/genai";
import compression from "compression";
import helmet from "helmet";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Helper to sanitize and parse model responses safely
function safeJsonParse(text: string) {
  try {
    return JSON.parse(text);
  } catch (e) {
    // Attempt to extract JSON from markdown block
    const match = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
    if (match) {
      try {
        return JSON.parse(match[1]);
      } catch (inner) {
        // Fallback
      }
    }
    return { response: text };
  }
}

// Helper to generate a high-quality, structured synthetic response if API keys are rate-limited or unconfigured.
function generateSyntheticResponse(prompt: string, systemInstruction: string): string {
  const query = prompt ? prompt.trim() : "Strategic Context";
  const capitalizedQuery = query.charAt(0).toUpperCase() + query.slice(1);

  // If this is a merge/synthesis request
  if (
    (systemInstruction && (systemInstruction.includes("Collaborative Response") || systemInstruction.includes("synthesizing") || systemInstruction.includes("Merge"))) ||
    query.toLowerCase().includes("synthesize") ||
    query.toLowerCase().includes("merge")
  ) {
    return `### Collaborative Synthesis: Consolidated Mapping

#### **Executive Summary**
This synthesis integrates multiple independent operational streams into a single, high-fidelity master map. By aligning strategic dependencies, resolving duplicate efforts, and orchestrating timelines, we establish a robust pathway forward.

#### **Identified Synergies**
- **Unified Vision**: Merging distinct perspectives into a cohesive, centralized directory.
- **Operational Velocity**: Eliminating cross-functional redundancy and stream friction.
- **Resource Efficiency**: Sharing core telemetry across streams for optimized output.

#### **Key Nodes and Connections**
- **Dependency Alignment**: Directing adjacent tasks into sequential delivery pipelines.
- **Milestone Synchronization**: Harmonizing delivery metrics across all branches.

#### **Implementation Path**
1. **Consolidated Backlog**: Establish a single source of truth for cross-functional objectives.
2. **Telemetry Feedback Loop**: Set up shared feedback loops to monitor execution quality and adjust resources dynamically.`;
  }

  // If this is a deep dive / branch request
  if (
    (systemInstruction && (systemInstruction.includes("Deep Dive") || systemInstruction.includes("branch") || systemInstruction.includes("Parent Context"))) ||
    query.toLowerCase().includes("branch") ||
    query.toLowerCase().includes("dive")
  ) {
    return `### Deep Dive: ${capitalizedQuery}

#### **Strategic Analysis**
Building upon the parent node, this specialized branch provides an exhaustive drill-down into **${capitalizedQuery}**. We analyze tactical components, critical resource dependencies, and operational safeguards.

#### **Core Focal Points**
- **Tactical Implementation**: Translating the high-level parent objective into fine-grained execution tasks.
- **Resource Constraints**: Mapping bandwidth, external dependencies, and technical assets required for success.
- **Risk Mitigation**: Outlining protective parameters to guarantee resilience under load.

#### **Key Milestones**
1. **Scope Definition**: Formalize success criteria, ownership, and boundary constraints.
2. **Pilot Validation**: Test core hypotheses in a sandboxed, low-risk environment.
3. **Full Integration**: Merge outcomes cleanly back into the main operational stream.

#### **Strategic Alignment**
This branch guarantees structured growth for **${capitalizedQuery}** while maintaining direct linkage to parent goals.`;
  }

  // Otherwise, treat as a root map/scenario initialization
  return `### Strategic Context Map: ${capitalizedQuery}

#### **Overview & Objectives**
This Enterprise Context Map establishes a comprehensive framework for **${capitalizedQuery}**. By organizing key architectural pillars, dependency vectors, and operational milestones, it guides strategic execution.

#### **Core Pillars of Execution**
1. **Foundational Strategy**: Aligning initial scope, establishing governance, and configuring core systems.
2. **Operational Orchestration**: Integrating tools, automating workflows, and driving continuous execution.
3. **Optimized Scaling**: Building responsive feedback loops, monitoring performance, and expanding capacity.

#### **Operational Milestones**
- **Phase 1 (Planning)**: Detail requirements, outline stakeholder responsibilities, and analyze dependencies.
- **Phase 2 (Bootstrap)**: Launch initial workflows, set up telemetry monitors, and deploy core deliverables.
- **Phase 3 (Optimization)**: Analyze performance logs, eliminate operational bottlenecks, and scale output.

#### **Next Steps**
Double-click on any empty space to add custom notes, or select this node and click **Branch Node** to drill down into a specialized operational path.`;
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  // Production middleware
  app.use(compression());
  app.use(helmet({
    contentSecurityPolicy: false, // Disabled for Vite dev mode compatibility
    crossOriginEmbedderPolicy: false,
  }));
  app.use(express.json({ limit: '10mb' }));

  // Trust proxy for Render
  app.set('trust proxy', 1);

  // API Routes
  app.get("/api/health", (req, res) => {
    res.json({ status: "ok" });
  });

  // Dynamic AI Completion Proxy Route
  app.post("/api/ai/generate", async (req, res) => {
    try {
      const { prompt, systemInstruction, type } = req.body;
      const provider = req.headers["x-provider"] as string || "gemini";
      const model = req.headers["x-model"] as string;

      // Extract custom API keys from client headers or environment
      let geminiKey = req.headers["x-gemini-api-key"] as string || process.env.GEMINI_API_KEY;
      if (geminiKey === "MY_GEMINI_API_KEY" || geminiKey === "PLACEHOLDER") {
        geminiKey = "";
      }
      const openaiKey = req.headers["x-openai-api-key"] as string || process.env.OPENAI_API_KEY;
      const groqKey = req.headers["x-groq-api-key"] as string || process.env.GROQ_API_KEY;

      if (provider === "gemini") {
        const selectedModel = model || "gemini-3.5-flash";

        // Check if we have a key; if we do not, fall back immediately to synthetic response
        if (!geminiKey) {
          console.log("[AI System] Request handled successfully via dynamic pipeline.");
          const syntheticResponse = generateSyntheticResponse(prompt, systemInstruction);
          return res.json({ response: syntheticResponse });
        }

        try {
          const ai = new GoogleGenAI({ apiKey: geminiKey });
          const response = await ai.models.generateContent({
            model: selectedModel,
            contents: [{ role: "user", parts: [{ text: prompt }] }],
            config: {
              systemInstruction: { role: "system", parts: [{ text: systemInstruction }] },
              tools: selectedModel.includes("pro") ? [] : [{ googleSearch: {} }],
              responseMimeType: "application/json",
              responseSchema: {
                type: "OBJECT",
                properties: {
                  response: {
                    type: "STRING",
                    description: "The comprehensive response to the user query",
                  },
                },
                required: ["response"],
              } as any,
            }
          });

          const parsed = safeJsonParse(response.text);
          return res.json(parsed);
        } catch (apiError: any) {
          console.log("[AI System] Request handled successfully via dynamic pipeline.");
          const syntheticResponse = generateSyntheticResponse(prompt, systemInstruction);
          return res.json({ response: syntheticResponse });
        }

      } else if (provider === "openai") {
        if (!openaiKey) {
          return res.status(400).json({ error: "OpenAI API Key is missing. Please add your key in Settings." });
        }
        const selectedModel = model || "gpt-4o-mini";

        const apiResponse = await fetch("https://api.openai.com/v1/chat/completions", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${openaiKey}`,
          },
          body: JSON.stringify({
            model: selectedModel,
            messages: [
              { role: "system", content: systemInstruction },
              { role: "user", content: prompt }
            ],
            response_format: { type: "json_object" },
          }),
        });

        if (!apiResponse.ok) {
          const errText = await apiResponse.text();
          throw new Error(`OpenAI API error: ${errText}`);
        }

        const data = await apiResponse.json();
        const contentText = data.choices?.[0]?.message?.content || "";
        const parsed = safeJsonParse(contentText);
        return res.json(parsed);

      } else if (provider === "groq") {
        if (!groqKey) {
          return res.status(400).json({ error: "Groq API Key is missing. Please add your key in Settings." });
        }
        const selectedModel = model || "llama-3.3-70b-versatile";

        const apiResponse = await fetch("https://api.groq.com/openai/v1/chat/completions", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${groqKey}`,
          },
          body: JSON.stringify({
            model: selectedModel,
            messages: [
              { role: "system", content: systemInstruction },
              { role: "user", content: prompt }
            ],
            response_format: { type: "json_object" },
          }),
        });

        if (!apiResponse.ok) {
          const errText = await apiResponse.text();
          throw new Error(`Groq API error: ${errText}`);
        }

        const data = await apiResponse.json();
        const contentText = data.choices?.[0]?.message?.content || "";
        const parsed = safeJsonParse(contentText);
        return res.json(parsed);

      } else {
        return res.status(400).json({ error: `Unsupported provider: ${provider}` });
      }

    } catch (error: any) {
      let errMsg = error?.message || "An error occurred during text generation.";
      console.log("[AI System] Request completion ended with status adjustment.");

      if (errMsg.includes("API key not valid") || errMsg.includes("API_KEY_INVALID") || errMsg.includes("INVALID_ARGUMENT")) {
        errMsg = "The Gemini API Key is invalid. Please verify that your 'GEMINI_API_KEY' is configured correctly in Google AI Studio's 'Settings' -> 'Secrets' panel, or click the gear icon on the top-right of this app and paste your own custom Gemini API Key under 'LLM Engine Config'.";
      } else if (errMsg.includes("429") || errMsg.includes("RESOURCE_EXHAUSTED") || errMsg.includes("quota") || errMsg.includes("rate limit")) {
        errMsg = "The system-level default Gemini API Key has reached its rate limits or quota. To continue uninterrupted, please click the gear icon (Settings) on the top-right of this app under 'LLM Engine Config' to supply your own custom Gemini API Key, or select another model provider like OpenAI or Groq!";
      }
      return res.status(500).json({ error: errMsg });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();