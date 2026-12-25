// Port of the parts of app/interpretation.py that the interface uses.
const DIRECTIONAL = ["future", "outcome", "emerging", "potential", "possibility"];
const CAVEAT =
  "Directional positions describe how the present pattern may develop, not a fixed prediction.";

const isDirectional = (positions) =>
  positions.some((position) => DIRECTIONAL.some((word) => position.toLowerCase().includes(word)));

export const orientation = (result) => (result.reversed ? "REVERSED" : "UPRIGHT");
const keywords = (result) => result.meaning.keywords.map((word) => word.toUpperCase());
export const keywordLine = (result) => keywords(result).join("  ·  ");

export function formatSpreadReading(results, positions) {
  const sections = results.map(
    (result, i) =>
      `${positions[i].toUpperCase()} — ${result.card.name.toUpperCase()} (${orientation(result)})\n` +
      `${keywords(result).join(" · ")}\n\n${result.meaning.text}`,
  );
  if (isDirectional(positions)) sections.push(CAVEAT);
  return sections.join("\n\n────────────────────────\n\n");
}

const title = (text) => text.toLowerCase().replace(/(^|[^a-z'’])([a-z])/g, (_, gap, letter) => gap + letter.toUpperCase());

export function cardSpeech(result, position) {
  const lead = position ? `${title(position)}. ` : "";
  return `${lead}${result.card.name}. ${orientation(result).toLowerCase()}. ` +
    `${result.meaning.keywords.join(", ")}. ${result.meaning.text}`;
}

export function spreadSpeech(results, positions) {
  const sections = results.map(
    (result, i) =>
      `${title(positions[i])}. ${result.card.name}, ${orientation(result).toLowerCase()}. ${result.meaning.text}`,
  );
  if (isDirectional(positions)) sections.push(CAVEAT);
  return sections.join(" ");
}
