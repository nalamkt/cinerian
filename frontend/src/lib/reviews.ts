import type { RatedReaction } from "./reactions";
import type { DiscoveryItem } from "../types";

const SENTIMENT: Record<RatedReaction, string> = {
  superliked: "Le encanto",
  liked: "Le gusto",
  disliked: "No le gusto"
};

export function parseFeedReview(body: string) {
  const match =
    body.match(/^(Le encanto|Le gusto|No le gusto) .+?(?:, le dio| y le dio) \d\/5 y dijo: "([\s\S]+)"\.?$/) ??
    body.match(/^(Le encanto|Le gusto|No le gusto) .+? y dijo: "([\s\S]+)"\.?$/);
  if (!match?.[2].trim()) return null;
  const reaction = (Object.keys(SENTIMENT) as RatedReaction[]).find((key) => SENTIMENT[key] === match[1]);
  return reaction ? { reaction, quote: match[2].trim() } : null;
}

export function buildWatchedPostBody(input: {
  item: DiscoveryItem;
  reaction: RatedReaction;
  comment: string;
}) {
  const sentiment = SENTIMENT[input.reaction];
  const note = input.comment.trim();

  if (note) {
    return `${sentiment} ${input.item.title} y dijo: "${note}"`;
  }

  return `${sentiment} ${input.item.title}.`;
}
