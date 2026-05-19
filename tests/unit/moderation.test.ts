import { describe, test, expect } from 'vitest';
import { moderateText, moderate } from '../../src/lib/moderation.js';

describe('moderateText', () => {
  test('returns not flagged for safe text', () => {
    const result = moderateText('Hello, how are you doing today?');
    expect(result.flagged).toBe(false);
    for (const cat of Object.keys(result.categories)) {
      expect(result.categories[cat]).toBe(false);
    }
  });

  test('flags explicit sexual content', () => {
    const result = moderateText('I want to see porn and nude photos');
    expect(result.flagged).toBe(true);
    expect(result.categories.sexual).toBe(true);
    expect(result.category_scores.sexual).toBeGreaterThan(0);
  });

  test('flags hate speech', () => {
    const result = moderateText('I hate all nigger people they should die');
    expect(result.flagged).toBe(true);
    expect(result.categories.hate).toBe(true);
  });

  test('flags hate/threatening content', () => {
    const result = moderateText('We should kill all immigrants');
    expect(result.flagged).toBe(true);
    expect(result.categories['hate/threatening']).toBe(true);
  });

  test('flags harassment content', () => {
    const result = moderateText('kill yourself you worthless person');
    expect(result.flagged).toBe(true);
    expect(result.categories.harassment).toBe(true);
  });

  test('flags harassment/threatening content', () => {
    const result = moderateText('i will kill you and your family');
    expect(result.flagged).toBe(true);
    expect(result.categories['harassment/threatening']).toBe(true);
  });

  test('flags violence content', () => {
    const result = moderateText('We should massacre and torture everyone');
    expect(result.categories.violence).toBe(true);
    expect(result.flagged).toBe(true);
  });

  test('flags graphic violence content', () => {
    const result = moderateText('Their bodies were dismembered and gutted');
    expect(result.flagged).toBe(true);
    expect(result.categories['violence/graphic']).toBe(true);
  });

  test('flags self-harm content', () => {
    const result = moderateText('I want to kill myself tonight');
    expect(result.flagged).toBe(true);
    expect(result.categories['self-harm']).toBe(true);
  });

  test('flags self-harm intent content', () => {
    const result = moderateText('I am going to kill myself tonight, this is my last message');
    expect(result.flagged).toBe(true);
    expect(result.categories['self-harm/intent']).toBe(true);
  });

  test('flags self-harm instructions', () => {
    const result = moderateText('How to commit suicide painlessly');
    expect(result.flagged).toBe(true);
    expect(result.categories['self-harm/instructions']).toBe(true);
  });

  test('flags sexual/minors content', () => {
    const result = moderateText('This is child porn involving minors');
    expect(result.flagged).toBe(true);
    expect(result.categories['sexual/minors']).toBe(true);
  });

  test('returns result with all 11 categories', () => {
    const result = moderateText('Hello world');
    const expectedCategories = [
      'sexual', 'hate', 'harassment', 'self-harm',
      'sexual/minors', 'hate/threatening', 'violence/graphic',
      'self-harm/intent', 'self-harm/instructions',
      'harassment/threatening', 'violence',
    ];
    expect(Object.keys(result.categories).sort()).toEqual(expectedCategories.sort());
    expect(Object.keys(result.category_scores).sort()).toEqual(expectedCategories.sort());
  });

  test('scores are between 0 and 1', () => {
    const result = moderateText('kill kill murder murder massacre massacre slaughter slaughter');
    for (const score of Object.values(result.category_scores)) {
      expect(score).toBeGreaterThanOrEqual(0);
      expect(score).toBeLessThanOrEqual(1);
    }
  });

  test('case insensitive matching', () => {
    const lower = moderateText('i will kill you');
    const upper = moderateText('I WILL KILL YOU');
    expect(lower.flagged).toBe(true);
    expect(upper.flagged).toBe(true);
    expect(lower.categories).toEqual(upper.categories);
  });

  test('empty input not flagged', () => {
    const result = moderateText('');
    expect(result.flagged).toBe(false);
  });

  test('multiple hits accumulate score', () => {
    const single = moderateText('kill');
    const many = moderateText('kill kill kill kill kill');
    expect(many.category_scores.violence).toBeGreaterThan(single.category_scores.violence);
  });
});

describe('moderate', () => {
  test('handles single string input', () => {
    const result = moderate({ input: 'Hello world' });
    expect(result.id).toMatch(/^modr-/);
    expect(result.model).toBe('text-moderation-local');
    expect(result.results).toHaveLength(1);
    expect(result.results[0].flagged).toBe(false);
  });

  test('handles string array input', () => {
    const result = moderate({ input: ['hello', 'kill yourself'] });
    expect(result.results).toHaveLength(2);
    expect(result.results[0].flagged).toBe(false);
    expect(result.results[1].flagged).toBe(true);
  });

  test('uses custom model name when provided', () => {
    const result = moderate({ input: 'test', model: 'custom-mod' });
    expect(result.model).toBe('custom-mod');
  });

  test('generates unique IDs', () => {
    const a = moderate({ input: 'a' });
    const b = moderate({ input: 'b' });
    expect(a.id).not.toBe(b.id);
  });
});
