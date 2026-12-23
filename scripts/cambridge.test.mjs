import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { generate } from './cambridge.mjs';

const data = JSON.parse(readFileSync(new URL('../src/features/subjects/cambridge.json', import.meta.url)));
test('seed is repeatable and only inserts missing shared data', () => {
  const output = generate(data);
  assert.equal(output, generate(structuredClone(data)));
  assert.doesNotMatch(output, /\b(update|delete|truncate|drop|user_subjects)\b/i);
  assert.match(output, /on conflict \(qualification_id, code\) do nothing/);
});
test('rejects broken provenance, ambiguity, numeric codes and route changes', () => {
  const maths = data.subjects.find(s => s.code === '0580');
  for (const change of [{ code: 580 }, { code: '580' }, { slug: 'math' }, { category: '' },
    { url: 'https://example.org' }, { grade: null }, { first: 3000 }]) {
    const subjects = data.subjects.map(s => s === maths ? { ...s, ...change } : s);
    assert.throws(() => generate({ ...data, subjects }));
  }
  assert.throws(() => generate({ ...data, subjects: [...data.subjects, maths] }), /Duplicate identity/);
});
