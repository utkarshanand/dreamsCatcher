import type {LyricVisualizerProps} from '../src/config';

export type Caption = LyricVisualizerProps['lyrics'][number];
export type WordChunk = {text: string; timestamp: [number, number | null]};

const maxWords = 5;
const maxCharacters = 28;
const maxDurationSeconds = 2.25;
const pauseThresholdSeconds = 0.34;
const targetLineCharacters = 20;
const phraseStarterWords = new Set([
  'and',
  'but',
  'cause',
  'even',
  'i',
  "i'd",
  "i'll",
  "i'm",
  "i've",
  'like',
  'memories',
  'tonight',
  'when',
  'while',
  'you',
]);

const cleanToken = (text: string) => text.trim().replace(/\s+/g, ' ');

const joinWords = (words: {text: string}[]) =>
  words
    .map((word) => cleanToken(word.text))
    .join(' ')
    .replace(/\s+([,.!?;:])/g, '$1');

const wordStart = (word: WordChunk) => word.timestamp[0];
const wordEnd = (word: WordChunk) => word.timestamp[1] ?? word.timestamp[0] + 0.45;

const endsSentence = (text: string) => /[.!?]$/.test(cleanToken(text));
const endsSoftPhrase = (text: string) => /[,;:]$/.test(cleanToken(text));
const isPhraseStarter = (text: string) =>
  phraseStarterWords.has(
    cleanToken(text)
      .toLowerCase()
      .replace(/^[^a-z']+|[^a-z']+$/g, ''),
  );

const balanceTwoLines = (text: string) => {
  if (text.length <= targetLineCharacters) return text;

  const words = text.split(/\s+/);
  if (words.length < 4) return text;

  let bestIndex = -1;
  let bestScore = Number.POSITIVE_INFINITY;
  for (let index = 1; index < words.length; index++) {
    const first = words.slice(0, index).join(' ');
    const second = words.slice(index).join(' ');
    const longestLine = Math.max(first.length, second.length);
    const balance = Math.abs(first.length - second.length);
    const score = longestLine * 2 + balance;

    if (longestLine <= targetLineCharacters + 8 && score < bestScore) {
      bestIndex = index;
      bestScore = score;
    }
  }

  if (bestIndex === -1) return text;
  return `${words.slice(0, bestIndex).join(' ')}\n${words.slice(bestIndex).join(' ')}`;
};

const createCaption = (words: WordChunk[]): Caption | null => {
  if (words.length === 0) return null;

  const startSeconds = Math.max(0, wordStart(words[0]));
  const endSeconds = Math.max(startSeconds + 0.45, wordEnd(words[words.length - 1]));

  return {
    text: balanceTwoLines(joinWords(words)),
    startSeconds,
    durationSeconds: Math.max(0.55, endSeconds - startSeconds),
    position: 'bottom',
    animation: 'fade',
  };
};

export const groupWordsIntoCaptions = (words: WordChunk[]): Caption[] => {
  const captions: Caption[] = [];
  let group: WordChunk[] = [];

  const flush = () => {
    const caption = createCaption(group);
    if (caption) captions.push(caption);
    group = [];
  };

  for (const word of words) {
    const cleaned = cleanToken(word.text);
    if (!cleaned) continue;

    const previous = group[group.length - 1];
    const candidate = [...group, {...word, text: cleaned}];
    const candidateText = joinWords(candidate);
    const candidateDuration = wordEnd(word) - wordStart(candidate[0]);
    const pause = previous ? wordStart(word) - wordEnd(previous) : 0;

    if (
      group.length > 0 &&
      (pause >= pauseThresholdSeconds ||
        endsSentence(previous.text) ||
        (endsSoftPhrase(previous.text) && joinWords(group).length >= 16) ||
        (group.length >= 3 && isPhraseStarter(cleaned)) ||
        candidate.length > maxWords ||
        candidateText.length > maxCharacters ||
        candidateDuration > maxDurationSeconds)
    ) {
      flush();
    }

    group.push({...word, text: cleaned});

    if (group.length >= 2 && endsSentence(cleaned)) {
      flush();
    }
  }

  flush();
  return captions;
};

export const reflowTimedCaptions = (captions: Caption[]) => {
  const timedWords = captions.flatMap((caption) => {
    const words = caption.text.replace(/\n/g, ' ').split(/\s+/).filter(Boolean);
    const wordDuration = caption.durationSeconds / Math.max(1, words.length);

    return words.map((text, index): WordChunk => {
      const start = caption.startSeconds + index * wordDuration;
      return {
        text,
        timestamp: [start, start + wordDuration],
      };
    });
  });

  return groupWordsIntoCaptions(timedWords);
};
