require("dotenv").config();
const express = require("express");
const path = require("path");
const Groq = require("groq-sdk");

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });
const HINDSIGHT_API_KEY = process.env.HINDSIGHT_API_KEY;
const HINDSIGHT_BANK_ID = process.env.HINDSIGHT_BANK_ID || "padhu-hackathon-bank";
const HINDSIGHT_BASE_URL = "https://api.hindsight.ai";

async function recallMemories(query) {
  if (!HINDSIGHT_API_KEY) return [];
  try {
    const res = await fetch(
      `${HINDSIGHT_BASE_URL}/v1/default/banks/${encodeURIComponent(HINDSIGHT_BANK_ID)}/memories/recall`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${HINDSIGHT_API_KEY}`,
        },
        body: JSON.stringify({ query, limit: 5 }),
      }
    );
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data.memories) ? data.memories : Array.isArray(data.results) ? data.results : [];
  } catch {
    return [];
  }
}

async function retainMemory(content, context = "customer-support") {
  if (!HINDSIGHT_API_KEY || !content) return;
  try {
    await fetch(
      `${HINDSIGHT_BASE_URL}/v1/default/banks/${encodeURIComponent(HINDSIGHT_BANK_ID)}/memories`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${HINDSIGHT_API_KEY}`,
        },
        body: JSON.stringify({
          items: [{ content, context }],
        }),
      }
    );
  } catch {}
}

app.post("/api/chat", async (req, res) => {
  try {
    const { message, useMemory = true } = req.body || {};
    if (!message || !message.trim()) {
      return res.status(400).json({ error: "Message is required" });
    }

    let memoryBlock = "";
    if (useMemory) {
      const memories = await recallMemories(message);
      if (memories.length > 0) {
        const lines = memories.map((m) => `- ${m.content || m.text || JSON.stringify(m)}`);
        memoryBlock = `\nRelevant past customer memory:\n${lines.join("\n")}`;
      }
    }

    const completion = await groq.chat.completions.create({
      model: "openai/gpt-oss-20b",
      messages: [
        {
          role: "system",
          content: `You are a helpful customer support agent.${memoryBlock}`,
        },
        {
          role: "user",
          content: message,
        },
      ],
    });

    const reply = completion.choices?.[0]?.message?.content || "Sorry, I couldn't generate a response.";

    if (useMemory) {
      await retainMemory(`Customer asked: ${message} | Agent replied: ${reply}`);
    }

    res.json({ reply, memoryUsed: useMemory });
  } catch (err) {
    res.status(500).json({ error: err.message || "Server error" });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
