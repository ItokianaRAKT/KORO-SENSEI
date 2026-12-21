import type { GenerateContentResponse } from '@google/genai';
import { describe, expect, it } from 'vitest';
import { fromGeminiResponse, toGeminiContents } from './gemini.js';

describe('gemini mapping', () => {
  it('maps a tool-calling conversation and merges consecutive tool results', () => {
    const contents = toGeminiContents([
      { role: 'user', content: 'ajoute deux tâches' },
      {
        role: 'assistant',
        content: '',
        toolCalls: [
          { id: '1', name: 'task_create', args: { title: 'a' }, providerData: 'sig' },
          { id: '2', name: 'task_create', args: { title: 'b' } },
        ],
      },
      { role: 'tool', toolCallId: '1', name: 'task_create', content: '{"ok":true}' },
      { role: 'tool', toolCallId: '2', name: 'task_create', content: '{"ok":true}' },
    ]);
    expect(contents.map((c) => c.role)).toEqual(['user', 'model', 'user']);
    expect(contents[1]?.parts?.[0]).toEqual({ functionCall: { name: 'task_create', args: { title: 'a' } }, thoughtSignature: 'sig' });
    expect(contents[2]?.parts).toHaveLength(2);
  });

  it('extracts text, tool calls (with signature) and usage, ignoring thoughts', () => {
    const res = {
      candidates: [
        {
          content: {
            parts: [
              { text: 'réflexion', thought: true },
              { text: 'Bonjour' },
              { functionCall: { name: 'x', args: { a: 1 } }, thoughtSignature: 'sig' },
            ],
          },
        },
      ],
      usageMetadata: { promptTokenCount: 100, candidatesTokenCount: 20, totalTokenCount: 150 },
    } as unknown as GenerateContentResponse;
    const out = fromGeminiResponse(res, 'm');
    expect(out.text).toBe('Bonjour');
    expect(out.toolCalls[0]).toMatchObject({ name: 'x', args: { a: 1 }, providerData: 'sig' });
    expect(out.usage).toEqual({ input: 100, output: 50 }); // thinking tokens count as output
  });
});
