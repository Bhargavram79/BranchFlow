import type { FeedbackAnalysis } from "../types.js";

const positiveWords = ["helpful", "friendly", "quick", "excellent", "great", "clear"];
const negativeWords = ["wait", "slow", "rude", "confusing", "delay", "long", "unhelpful"];
const topics: Record<string, string[]> = {
  "Long wait": ["wait", "long", "slow", "delay"],
  "Staff interaction": ["rude", "friendly", "helpful", "unhelpful"],
  "Service clarity": ["confusing", "clear"],
};

export function analyzeFeedback(comments: string[]): FeedbackAnalysis {
  let positive = 0;
  let neutral = 0;
  let negative = 0;
  const topicCounts = new Map<string, number>();
  for (const comment of comments.filter((item) => typeof item === "string")) {
    const text = comment.toLowerCase();
    const positives = positiveWords.filter((word) => text.includes(word)).length;
    const negatives = negativeWords.filter((word) => text.includes(word)).length;
    if (positives > negatives) positive++;
    else if (negatives > positives) negative++;
    else neutral++;
    for (const [topic, words] of Object.entries(topics)) {
      if (words.some((word) => text.includes(word))) {
        topicCounts.set(topic, (topicCounts.get(topic) ?? 0) + 1);
      }
    }
  }
  const commonComplaints = [...topicCounts.entries()]
    .filter(([topic]) => topic !== "Staff interaction" || negative > 0)
    .map(([topic, mentions]) => ({ topic, mentions }))
    .sort((a, b) => b.mentions - a.mentions || a.topic.localeCompare(b.topic));
  return {
    total: positive + neutral + negative,
    sentiment: { positive, neutral, negative },
    commonComplaints,
    recurringIssues: commonComplaints
      .filter((item) => item.mentions >= 2)
      .map((item) => `${item.topic} appears in ${item.mentions} comments.`),
    method: "Transparent keyword counts; comments are not sent to an external service.",
  };
}
