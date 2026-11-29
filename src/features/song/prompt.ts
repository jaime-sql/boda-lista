import extractPrompt from '../../../evals/prompts/extract.json';

const songTask = extractPrompt.tasks.song;

export const SONG_SYSTEM = [extractPrompt.system, songTask.instruction, JSON.stringify(songTask.output_schema)].join(
  '\n\n',
);

export function buildSongUserPrompt(text: string, lang: 'es' | 'en'): string {
  return extractPrompt.user_template
    .replace('{task}', 'song')
    .replace('{lang}', lang)
    .replace('{text}', text);
}

const batchSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['songs'],
  properties: {
    songs: { type: 'array', items: songTask.output_schema },
  },
};

export const SONG_BATCH_SYSTEM = [
  extractPrompt.system,
  songTask.instruction,
  'The message lists several song lines. Return one JSON object {"songs":[...]} with one schema object per line, in the same order. Do not merge or drop lines. When a line states a title or artist, copy those strings in full and do not drop words.',
  JSON.stringify(batchSchema),
].join('\n\n');

export function buildSongBatchUserPrompt(texts: readonly string[], lang: 'es' | 'en'): string {
  const lines = texts.map((text, index) => `${index + 1}. ${text}`).join('\n');
  return `Task: song\nLanguage: ${lang}\nMessages:\n${lines}\n\nReturn only a JSON object {"songs":[...]}.`;
}
