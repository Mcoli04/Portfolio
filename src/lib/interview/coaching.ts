import { getOpenAIClient, CHAT_MODEL } from "@/lib/ai/openai-client";

const SYSTEM_PROMPT = `You are an interview coach. Give feedback on a candidate's practice answer in at most 4 short bullet points: structure, clarity, relevance to the question, and one concrete improvement. Judge only what they wrote. Never invent facts about the candidate, and never suggest claiming experience, results or numbers they did not mention — if something is missing, tell them to add it only if it is true.`;

/** Optional AI coaching on a practice answer; null when OpenAI isn't configured or the call fails. */
export async function coachAnswer(question: string, answer: string, jobTitle: string): Promise<string | null> {
  const client = getOpenAIClient();
  if (!client) return null;
  try {
    const completion = await client.chat.completions.create({
      model: CHAT_MODEL,
      temperature: 0.3,
      max_tokens: 300,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: `Role: ${jobTitle}\nQuestion: ${question}\n\nCandidate's answer:\n"""\n${answer}\n"""` },
      ],
    });
    return completion.choices[0]?.message?.content?.trim() || null;
  } catch (error) {
    console.error("[interview] coaching failed", error instanceof Error ? error.message : error);
    return null;
  }
}
