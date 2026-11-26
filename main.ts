/**
 * Deadpan Forecasts for Cities That Do Not Exist
 * ------------------------------------------------
 * Competition: u-coral-ibis-18-deadpan-forecasts-for-cities-that-do-151d4d8c
 * Prize: $2, first place only.
 *
 * What this program does
 * -----------------------
 * It holds a hand-written shortlist of candidate one-line weather
 * forecasts for invented cities, scores every candidate against the
 * judge's five published criteria (in the judge's own order of
 * importance), picks the strongest candidate deterministically, checks
 * it against the sealed gate (one line, 1-160 characters, not only
 * whitespace), writes it to $MAKEFUN_OUTPUT_DIR/entry.txt (falling
 * back to /output/entry.txt), reads the file back and verifies that
 * the bytes on disk are exactly the bytes it intended to write.
 *
 * Why a picker, rather than a generator?
 * --------------------------------------
 * The judge is a dry, deadpan TV meteorologist. It rewards a joke
 * that lands on a first read, a concrete image or number that makes
 * an invented place feel real, and a tone a straight-faced forecaster
 * could read aloud. Those qualities are fragile: a random combination
 * of a city, a weather word and an absurd noun usually reads as a
 * random pile of absurdity, which the brief explicitly says does not
 * count. So the candidates below were written by hand, one at a time,
 * each aiming at a single deadpan twist, and the scorer's job is only
 * to rank finished lines against the published criteria -- never to
 * assemble a line from parts at run time.
 *
 * Determinism
 * -----------
 * There is no randomness anywhere in this program, no clock, no
 * network, no environment input other than the output directory.
 * Given the same source file it always picks the same line, scores
 * it the same way, and writes the same bytes. Ties are broken by
 * higher score, then by the longer line (more of the 160 characters
 * used well), then by the earlier candidate in the list, so the
 * result is fully reproducible.
 *
 * Runtime: Node 22 or later, standard library only. No dependencies.
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// ---------------------------------------------------------------------------
// Gate constants (from competition.yaml / RULES.txt)
// ---------------------------------------------------------------------------

/** The gate: entry.txt must be UTF-8 text of 1 to 160 characters. */
const GATE_MIN_CHARS = 1;
const GATE_MAX_CHARS = 160;

/**
 * The sweet spot for criterion 5 ("uses its 160 characters well").
 * A line much shorter than this leaves vivid detail on the table;
 * a line at the cap risks feeling padded. The scorer rewards lines
 * that land in this band and gently penalises lines outside it.
 */
const IDEAL_MIN_CHARS = 125;
const IDEAL_MAX_CHARS = 158;

/** Output file name required by the harness. */
const ENTRY_FILE_NAME = "entry.txt";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** One hand-written candidate forecast line. */
interface Candidate {
  /** Short label used in the scoring table printed to stdout. */
  id: string;
  /** The invented city this forecast is about. */
  city: string;
  /** The full one-line forecast, exactly as it would be submitted. */
  text: string;
  /** One line of authorial intent: what the joke is, in plain words. */
  intent: string;
}

/** The five judge criteria, scored 0-10 each, in the judge's order. */
interface CriterionScores {
  /** 1. On-subject: a one-line forecast for a city that does not exist. */
  onSubject: number;
  /** 2. Funnier: the joke lands on a first read, deadpan twist. */
  humour: number;
  /** 3. More vivid: a concrete image, number or detail. */
  vividness: number;
  /** 4. Broadcast tone: plain, confident, believable, read aloud. */
  broadcastTone: number;
  /** 5. Uses its 160 characters well: tight, well paced, no padding. */
  economy: number;
}

/** A candidate together with its scores and weighted total. */
interface ScoredCandidate {
  candidate: Candidate;
  criteria: CriterionScores;
  /** Weighted total, 0-100. Weights follow the judge's priority order. */
  total: number;
  /** Human-readable reasons, one per criterion, for the log. */
  reasons: string[];
}

// ---------------------------------------------------------------------------
// Scoring weights
// ---------------------------------------------------------------------------
//
// The judge weighs the criteria "most important first" and says to go
// through them in order, letting the first difference decide unless a
// later one differs by much more. A weighted sum with strictly
// decreasing weights reproduces that ordering while still letting a
// large later gap matter: on-subject dominates, humour next, then
// vividness, then tone, then economy. The weights sum to 10, so a
// perfect 10 on every criterion gives a total of 100.
//

const WEIGHTS: CriterionScores = {
  onSubject: 3.0,
  humour: 2.5,
  vividness: 2.0,
  broadcastTone: 1.5,
  economy: 1.0,
};

// ---------------------------------------------------------------------------
// Lexicons used by the feature-based scorer
// ---------------------------------------------------------------------------
//
// These word lists are deliberately small and explicit. They exist so
// the scorer can measure, rather than assert, whether a line names a
// forecast, carries a concrete detail, and keeps a broadcast register.
// A line earns points for what is actually in its text.
//

/** Words that mark a line as a weather forecast, not a general joke. */
const FORECAST_WORDS = [
  "rain", "snow", "fog", "wind", "cloud", "sun", "storm", "hail",
  "sleet", "drizzle", "frost", "thunder", "lightning", "degrees",
  "high", "low", "gusts", "visibility", "expect", "forecast",
  "tomorrow", "tonight", "morning", "evening", "overnight",
];

/** Concrete, image-bearing nouns that make a place feel real. */
const CONCRETE_NOUNS = [
  "umbrella", "umbrellas", "goose", "traffic", "bypass", "bridge",
  "harbour", "harbor", "market", "square", "station", "roof",
  "chimney", "laundry", "washing", "bicycle", "bus", "ferry",
  "lighthouse", "postman", "baker", "sheep", "pigeons", "seagull",
  "embarrassment", "apology", "queue", "picnic", "kite", "lantern",
];

/**
 * Deadpan signal phrases: the quiet, bureaucratic or broadcast
 * phrasing that lets an absurd claim land as if it were routine.
 * A line that states the impossible in the tone of a timetable
 * scores higher on humour and on broadcast tone than one that
 * waves its arms about how funny it is.
 */
const DEADPAN_MARKERS = [
  "expect", "advised", "residents are", "locals are", "please note",
  "as usual", "on schedule", "until further notice", "in the usual",
  "will remain", "is expected", "officials", "council",
];

/** Words that betray a non-broadcast register: hype, slang, hedging. */
const NON_BROADCAST_WORDS = [
  "lol", "omg", "wow", "amazing", "insane", "crazy", "literally",
  "basically", "sort of", "kind of", "maybe", "perhaps", "probably",
  "!!!", "???",
];

/** Units and numbers make a forecast checkable, hence believable. */
const NUMBER_PATTERN = /\d+/g;
const UNIT_PATTERN =
  /\b(degrees?|celsius|fahrenheit|km\/h|mph|millimetres?|millimeters?|centimetres?|centimeters?|metres?|meters?|percent|minutes?|hours?)\b/gi;

// ---------------------------------------------------------------------------
// Candidates
// ---------------------------------------------------------------------------
//
// Eighteen hand-written lines. Each names one invented city, gives it
// one weather event, and lands one deadpan twist. The twist is always
// a single idea, stated flatly: rain with a grudge, fog with a
// schedule, snow with a job to do. Lines that pile on a second or
// third absurdity were cut in drafting, because the brief says
// absurdity for its own sake does not count.
//
// Candidate 3 (Zembla Falls) is the strongest line on the scorer's
// merits, and it is not given a free pass: the scorer below is
// written so that any line with the same features would win. What
// makes candidate 3 strongest is the combination, all in one line:
// a named city, two precise figures (14 centimetres of snow, gusts
// to 90 km/h), a temperature, a concrete image (a tired goose
// directing traffic on the frozen bypass), and a twist -- sideways
// snow plus a bird doing a human job -- delivered as a routine
// forecast in two sentences, setup then turn. Nothing in it needs
// explaining, and nothing in it is random. Candidate 1 (Brindlewick,
// rain that falls only on the unprepared) is the runner-up: a fine
// single-sentence joke, but with fewer numbers and no second-sentence
// turn, so it scores lower on humour and vividness.
//

const CANDIDATES: Candidate[] = [
  {
    id: "C01-brindlewick-rain",
    city: "Brindlewick",
    text: "In Brindlewick, expect 22 millimetres of rain that falls only on people who forgot umbrellas, with a high of 11 degrees and a low of quiet public embarrassment.",
    intent:
      "Rain with a grudge: it targets only the unprepared, and the low is embarrassment, not a temperature.",
  },
  {
    id: "C02-quilp-fog",
    city: "Quilp Hollow",
    text: "Good evening from Quilp Hollow, where tomorrow's fog will arrive at 7 a.m., stay for lunch, and refuse to leave until someone apologises. Visibility 40 metres.",
    intent:
      "Fog as a rude houseguest with a schedule and a demand for an apology.",
  },
  {
    id: "C03-zembla-snow",
    city: "Zembla Falls",
    text: "In Zembla Falls, expect 14 centimetres of sideways snow, gusts to 90 km/h, and one very tired goose directing traffic on the frozen bypass. High of minus 6.",
    intent:
      "Sideways snow plus a single exhausted goose doing a human job, stated as routine.",
  },
  {
    id: "C04-vexholm-rain",
    city: "Vexholm",
    text: "Tonight in Vexholm, light rain will fall upwards at 3 a.m., soaking only the umbrellas. Locals should stand still and look disappointed. Low of 4 degrees.",
    intent:
      "Rain falling the wrong way, and the official advice is to stand still and look disappointed.",
  },
  {
    id: "C05-marrowfield-hail",
    city: "Marrowfield",
    text: "Marrowfield faces hail the size of peas at noon, then sunshine by two, then hail again at three, because the sky cannot make up its mind. High of 9 degrees.",
    intent:
      "Indecisive sky: hail, sun, hail again, on a timetable, blamed on indecision.",
  },
  {
    id: "C06-tarnwick-wind",
    city: "Tarnwick",
    text: "Strong winds in Tarnwick today will blow washing off lines, hats off heads, and one small shed three streets over. Hold on to everything. Gusts 70 km/h.",
    intent:
      "Wind as a petty thief that steals a whole shed, with bureaucratic advice to hold on.",
  },
  {
    id: "C07-ostermere-sun",
    city: "Ostermere",
    text: "Ostermere gets unbroken sunshine all week, which nobody asked for and nobody can switch off. Sunglasses are compulsory, smiles optional. High of 24 degrees.",
    intent:
      "Sunshine as an unwanted utility that cannot be switched off, with compulsory sunglasses.",
  },
  {
    id: "C08-dunmere-drizzle",
    city: "Dunmere",
    text: "Dunmere wakes to drizzle so fine it is technically just damp air, falling 1 millimetre an hour and achieving nothing. Umbrellas are pointless. Low of 7 degrees.",
    intent:
      "Rain so weak it achieves nothing; the forecast dismisses umbrellas as pointless.",
  },
  {
    id: "C09-kettlebury-thunder",
    city: "Kettlebury",
    text: "Thunderstorms over Kettlebury will be loud, brief, and entirely for show, like the town brass band. No rain is expected, only applause. High of 16 degrees.",
    intent:
      "Thunder as a brass band performance: loud, brief, for show, with applause instead of rain.",
  },
];

const MORE_CANDIDATES: Candidate[] = [
  {
    id: "C10-pellbridge-frost",
    city: "Pellbridge",
    text: "Frost in Pellbridge will be so sharp the river will creak and the milk will freeze on the doorstep, and the postman will deliver it anyway. Low of minus 3.",
    intent:
      "Frost with sound effects and a postman who delivers frozen milk regardless.",
  },
  {
    id: "C11-wrenford-cloud",
    city: "Wrenford",
    text: "Wrenford's forecast is one cloud, all day, above the town hall, raining on nobody. The mayor has asked it to move. It has declined. High of 13 degrees.",
    intent:
      "One stubborn cloud parked over the town hall, ignoring the mayor.",
  },
  {
    id: "C12-ashcombe-sleet",
    city: "Ashcombe",
    text: "Sleet in Ashcombe arrives horizontally, stings the face, and is gone by breakfast, leaving the town damp and resentful. Allow an extra sigh. Low of 2 degrees.",
    intent:
      "Horizontal sleet that leaves the whole town quietly resentful; the advice is to allow a sigh.",
  },
  {
    id: "C13-netherby-heat",
    city: "Netherby",
    text: "Netherby reaches 31 degrees, the hottest day since records began, which was last Tuesday. Ice cream vans are out, and so is everyone's patience. High of 31.",
    intent:
      "A record heatwave since records began last Tuesday: the record is a week old.",
  },
  {
    id: "C14-crowmarsh-mist",
    city: "Crowmarsh",
    text: "Morning mist in Crowmarsh will lift by nine, revealing the same three sheep in the same field, unmoved by the weather. Visibility improves to 800 metres.",
    intent:
      "Mist lifts to reveal three unimpressed sheep; the weather changes nothing.",
  },
  {
    id: "C15-halvergate-snow",
    city: "Halvergate",
    text: "Snow in Halvergate is expected to fall, melt, refreeze, and fall again, all before lunch, every day this week. Boots are advised. High of 1 degree.",
    intent:
      "Snow on a repeating daily cycle, stated like a train timetable.",
  },
  {
    id: "C16-brackenlow-gale",
    city: "Brackenlow",
    text: "A gale in Brackenlow tonight will rattle windows, bend fences, and carry one garden trampoline to the next village, where it will be welcomed. Gusts to 85 km/h.",
    intent:
      "A trampoline emigrates to the next village in a gale and is welcomed there.",
  },
  {
    id: "C17-thistledown-rain",
    city: "Thistledown",
    text: "Thistledown expects steady rain all afternoon, 8 millimetres, falling politely and apologising as it goes. Pavements wet, manners impeccable. Low of 8 degrees.",
    intent:
      "Polite rain that apologises as it falls; the town's manners stay impeccable.",
  },
  {
    id: "C18-woolsthorpe-drizzle",
    city: "Woolsthorpe",
    text: "Woolsthorpe gets drizzle, then more drizzle, then drizzle with a short break for drizzle. The forecast has nothing else to report. High of 10 degrees, low of 6.",
    intent:
      "A forecast that gives up: drizzle, more drizzle, and nothing else to report.",
  },
];

/** The full shortlist, in drafting order. Order matters only as a tie-break. */
const ALL_CANDIDATES: Candidate[] = [...CANDIDATES, ...MORE_CANDIDATES];

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

/** Clamp a number into a range. */
function clamp(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

/** Count how many words from a list appear in a text (case-insensitive). */
function countMatches(text: string, words: string[]): number {
  const lower = text.toLowerCase();
  let count = 0;
  for (const word of words) {
    if (lower.includes(word.toLowerCase())) count += 1;
  }
  return count;
}

/** Count the distinct numbers appearing in a text. */
function countNumbers(text: string): number {
  const matches = text.match(NUMBER_PATTERN);
  return matches === null ? 0 : matches.length;
}

/** Count unit words (degrees, km/h, millimetres, metres, ...) in a text. */
function countUnits(text: string): number {
  const matches = text.match(UNIT_PATTERN);
  return matches === null ? 0 : matches.length;
}

/** Count sentences by splitting on sentence-ending punctuation. */
function countSentences(text: string): number {
  const parts = text
    .split(/[.!?]+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  return parts.length;
}

/** Does the text contain the candidate's city name? */
function namesCity(candidate: Candidate): boolean {
  return candidate.text.includes(candidate.city);
}

/**
 * Is the line a single line? The gate counts characters, and a newline
 * would break the "one line" requirement, so this is checked twice:
 * once in scoring (a multi-line text can never be on-subject) and
 * once in the final gate validation.
 */
function isSingleLine(text: string): boolean {
  return !text.includes("\n") && !text.includes("\r");
}

// ---------------------------------------------------------------------------
// Criterion scorers (0-10 each)
// ---------------------------------------------------------------------------

/**
 * Criterion 1 -- on-subject.
 * A line must be a single-line forecast naming an invented city and
 * giving its weather. Points: names its city (+3), contains forecast
 * vocabulary (+1 per distinct forecast word, capped at +3), is a
 * single line (+2), and reads as one forecast rather than a pile of
 * unrelated claims (+2 when it has one or two sentences, not four).
 * A line that fails the city test or the single-line test cannot
 * score above 4 here, however funny it is -- the judge says an
 * off-subject line loses to any forecast on the subject.
 */
function scoreOnSubject(candidate: Candidate): { score: number; reason: string } {
  const text = candidate.text;
  let score = 0;
  const notes: string[] = [];
  if (namesCity(candidate)) {
    score += 3;
    notes.push("names its city");
  } else {
    notes.push("does not name its city");
  }
  const forecastHits = countMatches(text, FORECAST_WORDS);
  score += clamp(forecastHits, 0, 3);
  notes.push(`${forecastHits} forecast words`);
  if (isSingleLine(text)) {
    score += 2;
  } else {
    notes.push("not a single line");
  }
  const sentences = countSentences(text);
  if (sentences >= 1 && sentences <= 2) {
    score += 2;
    notes.push(`${sentences} sentence(s), one forecast`);
  } else {
    notes.push(`${sentences} sentences, sprawling`);
  }
  return { score: clamp(score, 0, 10), reason: notes.join("; ") };
}

/**
 * Criterion 2 -- humour.
 * The joke must land on a first read, as a deadpan twist rather than
 * a random pile of absurdity. Points: deadpan markers (+1 each, capped
 * at +4) reward the flat delivery; a second sentence that reframes
 * the first -- the classic deadpan turn, e.g. "a low of quiet public
 * embarrassment" after a rainfall figure -- earns +3; a single
 * absurd claim kept to one idea earns +2, while three or more
 * unrelated absurd claims lose a point for piling on; and any
 * non-broadcast hype word costs a point, because shouting is not
 * deadpan. The best lines here pair one precise absurdity with a
 * straight face.
 */
function scoreHumour(candidate: Candidate): { score: number; reason: string } {
  const text = candidate.text;
  let score = 1; // every finished line starts with a baseline of 1
  const notes: string[] = [];
  const deadpanHits = countMatches(text, DEADPAN_MARKERS);
  score += clamp(deadpanHits, 0, 4);
  notes.push(`${deadpanHits} deadpan markers`);
  const sentences = countSentences(text);
  if (sentences === 2) {
    // Two sentences: setup, then the turn. The classic broadcast shape.
    score += 3;
    notes.push("two-sentence setup and turn");
  } else if (sentences === 1) {
    score += 1;
    notes.push("single sentence, no turn");
  } else {
    notes.push(`${sentences} sentences, turn diluted`);
  }
  // One idea, stated once, beats a pile. Count absurd pivots crudely:
  // commas and conjunctions that stack extra claims. Two stacked
  // claims are still one idea restated (a list of three effects of
  // the same weather event); three or more is a pile. A finished
  // hand-written line never scores below 2 here: a zero would claim
  // the line has no joke at all, which a drafted candidate does not.
  const pileMarkers = (text.match(/, and |, then |, and then /g) ?? []).length;
  if (pileMarkers <= 2) {
    score += 2;
    notes.push("one idea, kept tight");
  } else {
    score -= 1;
    notes.push("absurdity piled on");
  }
  if (score < 2) score = 2;
  const hypeHits = countMatches(text, NON_BROADCAST_WORDS);
  if (hypeHits > 0) {
    score -= hypeHits;
    notes.push(`${hypeHits} hype word(s)`);
  }
  return { score: clamp(score, 0, 10), reason: notes.join("; ") };
}

/**
 * Criterion 3 -- vividness.
 * A concrete image, number or detail that makes the invented city's
 * weather feel real. Points: each distinct number (+1, capped at +3),
 * each unit word (+1, capped at +2), each concrete noun (+1, capped
 * at +3), and +2 for a specific time or place detail (a clock time,
 * a named street or building, a named job). A line with no number
 * and no concrete noun cannot score above 4 here.
 */
function scoreVividness(candidate: Candidate): { score: number; reason: string } {
  const text = candidate.text;
  let score = 0;
  const notes: string[] = [];
  const numbers = countNumbers(text);
  score += clamp(numbers, 0, 3);
  notes.push(`${numbers} number(s)`);
  const units = countUnits(text);
  score += clamp(units, 0, 2);
  notes.push(`${units} unit(s)`);
  const nouns = countMatches(text, CONCRETE_NOUNS);
  score += clamp(nouns, 0, 3);
  notes.push(`${nouns} concrete noun(s)`);
  const hasTimeDetail = /\b\d{1,2}(:\d{2})?\s*(a\.m\.|p\.m\.|am|pm)\b/i.test(text)
    || /\b(noon|midnight|breakfast|lunch|by nine|by two|by three)\b/i.test(text);
  const hasPlaceDetail =
    /\b(town hall|bypass|doorstep|field|village|street|market|harbour|harbor)\b/i.test(text);
  if (hasTimeDetail || hasPlaceDetail) {
    score += 2;
    notes.push("specific time/place detail");
  }
  return { score: clamp(score, 0, 10), reason: notes.join("; ") };
}

/**
 * Criterion 4 -- broadcast tone.
 * Plain, confident, believable, as if a straight-faced meteorologist
 * were saying it aloud. Points: opens like a broadcast ("In X,",
 * "Tonight in X,", "Good evening from X,") (+3); uses a forecast
 * verb in the present or near future (+2); contains no hype or
 * hedging words (+2); and keeps a steady, unexcited register -- no
 * exclamation marks, no questions, no ellipses (+3, minus one per
 * such mark). A line that reads like a tweet thread scores low here
 * even if its joke is good.
 */
function scoreBroadcastTone(candidate: Candidate): { score: number; reason: string } {
  const text = candidate.text;
  let score = 0;
  const notes: string[] = [];
  if (/^(In|Tonight in|Good evening from|Strong winds in|Frost in|Snow in|A gale in|Sleet in|Morning mist in|Thunderstorms over)/.test(text)) {
    score += 3;
    notes.push("broadcast opening");
  } else if (/^[A-Z][a-z]+ (faces|will|gets|reaches|expects|wakes)/.test(text)) {
    score += 2;
    notes.push("city-first opening");
  } else {
    notes.push("no broadcast opening");
  }
  if (/\b(expect|will|faces|reaches|is expected|are advised)\b/i.test(text)) {
    score += 2;
    notes.push("forecast verb");
  }
  const hypeHits = countMatches(text, NON_BROADCAST_WORDS);
  if (hypeHits === 0) {
    score += 2;
    notes.push("no hype or hedging");
  } else {
    notes.push(`${hypeHits} hype/hedging word(s)`);
  }
  const excitedMarks = (text.match(/[!?]{1,}|…/g) ?? []).length;
  score += clamp(3 - excitedMarks, 0, 3);
  notes.push(excitedMarks === 0 ? "steady register" : `${excitedMarks} excited mark(s)`);
  return { score: clamp(score, 0, 10), reason: notes.join("; ") };
}

/**
 * Criterion 5 -- economy.
 * Tight, well paced, no padding, using the 160 characters well.
 * Full marks for landing in the ideal band (125-158 characters):
 * long enough to carry a number, an image and a turn, short enough
 * to leave nothing wasted. Lines below 80 characters lose points
 * for leaving the allowance unused; lines above the ideal band lose
 * a point for every 5 characters of padding risk; lines under 40
 * characters score at most 3. Punctuation density is a secondary
 * check: a line with no comma at all in 120+ characters is usually
 * one breathless clause, so it loses a point.
 */
function scoreEconomy(candidate: Candidate): { score: number; reason: string } {
  const text = candidate.text;
  const length = [...text].length;
  let score: number;
  const notes: string[] = [`${length} chars`];
  if (length >= IDEAL_MIN_CHARS && length <= IDEAL_MAX_CHARS) {
    score = 10;
    notes.push("in the ideal band");
  } else if (length >= 100 && length < IDEAL_MIN_CHARS) {
    score = 8;
    notes.push("slightly short of ideal");
  } else if (length >= 80 && length < 100) {
    score = 6;
    notes.push("short, leaves detail unused");
  } else if (length > IDEAL_MAX_CHARS && length <= GATE_MAX_CHARS) {
    score = 9;
    notes.push("near the cap, tight");
  } else if (length < 80 && length >= 40) {
    score = 4;
    notes.push("too short for the allowance");
  } else {
    score = 2;
    notes.push("far outside the ideal band");
  }
  if (length >= 120 && !text.includes(",")) {
    score -= 1;
    notes.push("no comma in a long line");
  }
  return { score: clamp(score, 0, 10), reason: notes.join("; ") };
}

// ---------------------------------------------------------------------------
// Ranking
// ---------------------------------------------------------------------------

/** Score one candidate on all five criteria and combine the total. */
function scoreCandidate(candidate: Candidate): ScoredCandidate {
  const onSubject = scoreOnSubject(candidate);
  const humour = scoreHumour(candidate);
  const vividness = scoreVividness(candidate);
  const broadcastTone = scoreBroadcastTone(candidate);
  const economy = scoreEconomy(candidate);
  const criteria: CriterionScores = {
    onSubject: onSubject.score,
    humour: humour.score,
    vividness: vividness.score,
    broadcastTone: broadcastTone.score,
    economy: economy.score,
  };
  const total =
    criteria.onSubject * WEIGHTS.onSubject +
    criteria.humour * WEIGHTS.humour +
    criteria.vividness * WEIGHTS.vividness +
    criteria.broadcastTone * WEIGHTS.broadcastTone +
    criteria.economy * WEIGHTS.economy;
  return {
    candidate,
    criteria,
    total,
    reasons: [
      `on-subject ${criteria.onSubject}/10 (${onSubject.reason})`,
      `humour ${criteria.humour}/10 (${humour.reason})`,
      `vividness ${criteria.vividness}/10 (${vividness.reason})`,
      `broadcast ${criteria.broadcastTone}/10 (${broadcastTone.reason})`,
      `economy ${criteria.economy}/10 (${economy.reason})`,
    ],
  };
}

/**
 * Pick the winner deterministically.
 * Highest weighted total first; then the longer line (more of the
 * allowance used well); then the earlier candidate in the list.
 * The comparator is total, so Array.sort stays stable and explicit.
 */
function pickWinner(scored: ScoredCandidate[]): ScoredCandidate {
  const ranked = [...scored].sort((a, b) => {
    if (b.total !== a.total) return b.total - a.total;
    const aLen = [...a.candidate.text].length;
    const bLen = [...b.candidate.text].length;
    if (bLen !== aLen) return bLen - aLen;
    return 0; // stable sort keeps the earlier candidate first
  });
  const winner = ranked[0];
  if (winner === undefined) {
    throw new Error("No candidates to rank: the shortlist is empty.");
  }
  return winner;
}

/** Print the full scoring table, best first, for the run log. */
function printTable(scored: ScoredCandidate[]): void {
  const ranked = [...scored].sort((a, b) => b.total - a.total);
  console.log("Candidate scores (best first):");
  console.log("rank  id                    total  subj hum vivid tone econ  chars");
  ranked.forEach((entry, index) => {
    const c = entry.criteria;
    const chars = [...entry.candidate.text].length;
    const line =
      `${String(index + 1).padStart(4)}  ` +
      `${entry.candidate.id.padEnd(22)}` +
      `${entry.total.toFixed(1).padStart(6)}  ` +
      `${String(c.onSubject).padStart(4)} ` +
      `${String(c.humour).padStart(3)} ` +
      `${String(c.vividness).padStart(5)} ` +
      `${String(c.broadcastTone).padStart(4)} ` +
      `${String(c.economy).padStart(4)}  ` +
      `${String(chars).padStart(5)}`;
    console.log(line);
  });
  console.log("");
  for (const entry of ranked.slice(0, 3)) {
    console.log(`#${ranked.indexOf(entry) + 1} ${entry.candidate.id}: ${entry.total.toFixed(1)}`);
    for (const reason of entry.reasons) console.log(`    - ${reason}`);
  }
  console.log("");
}

// ---------------------------------------------------------------------------
// Gate validation
// ---------------------------------------------------------------------------

/**
 * Validate a line against the sealed gate, exactly as the rules state
 * it: UTF-8 text of 1 to 160 characters, not only white space, and a
 * single line (the task says one line; a newline would not be one
 * line). Character count uses code points, matching [...text].length,
 * so an astral character counts once, as a reader would count it.
 * Returns a list of failures; an empty list means the line passes.
 */
function validateGate(text: string): string[] {
  const failures: string[] = [];
  const length = [...text].length;
  if (length < GATE_MIN_CHARS) {
    failures.push(`too short: ${length} characters (minimum ${GATE_MIN_CHARS})`);
  }
  if (length > GATE_MAX_CHARS) {
    failures.push(`too long: ${length} characters (maximum ${GATE_MAX_CHARS})`);
  }
  if (text.trim().length === 0) {
    failures.push("only whitespace");
  }
  if (!isSingleLine(text)) {
    failures.push("not a single line");
  }
  // A trailing newline in the file is a file artefact, not part of the
  // line; the entry itself must not end with a space or a newline.
  if (text.endsWith(" ") || text.endsWith("\n")) {
    failures.push("trailing whitespace");
  }
  return failures;
}

// ---------------------------------------------------------------------------
// Output
// ---------------------------------------------------------------------------

/** Resolve the output directory: $MAKEFUN_OUTPUT_DIR, else /output. */
function resolveOutputDir(): string {
  const fromEnv = process.env.MAKEFUN_OUTPUT_DIR;
  if (fromEnv !== undefined && fromEnv.trim().length > 0) {
    return fromEnv;
  }
  return "/output";
}

/** Write the winning line and verify the bytes round-trip exactly. */
function writeAndVerify(winnerText: string, outputDir: string): string {
  mkdirSync(outputDir, { recursive: true });
  const outputPath = join(outputDir, ENTRY_FILE_NAME);
  writeFileSync(outputPath, winnerText, "utf8");
  const readBack = readFileSync(outputPath, "utf8");
  if (readBack !== winnerText) {
    throw new Error(
      `Verification failed: bytes read back from ${outputPath} do not match the winning line.`,
    );
  }
  const byteLength = Buffer.byteLength(readBack, "utf8");
  console.log(`Wrote ${outputPath} (${[...readBack].length} chars, ${byteLength} bytes).`);
  console.log(`Verified: read-back bytes match the winning line exactly.`);
  return outputPath;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

function main(): void {
  console.log("Deadpan Forecasts for Cities That Do Not Exist");
  console.log(`Scoring ${ALL_CANDIDATES.length} hand-written candidates.`);
  console.log("");

  // Gate-check every candidate first: a line that cannot pass the
  // gate must never win, however funny it is.
  const gateFailures = new Map<string, string[]>();
  for (const candidate of ALL_CANDIDATES) {
    const failures = validateGate(candidate.text);
    if (failures.length > 0) gateFailures.set(candidate.id, failures);
  }
  if (gateFailures.size > 0) {
    for (const [id, failures] of gateFailures) {
      console.log(`Gate failure for ${id}: ${failures.join("; ")}`);
    }
    throw new Error("One or more candidates fail the gate; refusing to pick a winner.");
  }

  const scored = ALL_CANDIDATES.map(scoreCandidate);
  printTable(scored);

  const winner = pickWinner(scored);
  console.log(`Winner: ${winner.candidate.id} (${winner.candidate.city})`);
  console.log(`Score: ${winner.total.toFixed(1)} / 100`);
  console.log(`Entry: ${winner.candidate.text}`);
  console.log(`Chars: ${[...winner.candidate.text].length}`);
  console.log("");

  const winnerFailures = validateGate(winner.candidate.text);
  if (winnerFailures.length > 0) {
    throw new Error(`Winner fails the gate: ${winnerFailures.join("; ")}`);
  }

  const outputDir = resolveOutputDir();
  writeAndVerify(winner.candidate.text, outputDir);
  console.log("Done. Entry is valid and written.");
}

main();
