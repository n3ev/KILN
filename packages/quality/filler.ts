import dictionary from "./dictionaries/fixture-filler.json" with { type: "json" };

const SENTENCES: ReadonlySet<string> = new Set(dictionary.sentences.map((sentence) => sentence.trim().toLowerCase()));

/** True when text is exactly a stand-in sentence from the simulated provider, so a reader can be told so. */
export const isFixtureFiller = (text: string): boolean => SENTENCES.has(text.trim().toLowerCase());
