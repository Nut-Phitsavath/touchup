const test = require('node:test');
const assert = require('node:assert');
const { stepNumber, specificity } = require('./steps');

test('arrow keys change the number at the caret and leave the rest', () => {
  assert.deepEqual(stepNumber('0 0 16px', 5, 10), { value: '0 0 26px', start: 4, end: 6 });
  assert.deepEqual(stepNumber('0 0 16px', 0, 1), { value: '1 0 16px', start: 0, end: 1 });
  assert.equal(stepNumber('1.6', 0, 0.1).value, '1.7');
  assert.equal(stepNumber('.5rem', 0, 0.1).value, '0.6rem');
  assert.equal(stepNumber('-4px', 4, 1).value, '-3px');
  assert.equal(stepNumber('calc(100% - 20px)', 17, 1).value, 'calc(100% - 21px)');
  assert.equal(stepNumber('1px solid #cfc5b6', 17, 1).value, '2px solid #cfc5b6');
});

test('a value without a number of its own is left alone', () => {
  for (const v of ['#fff', '#123456', 'red', 'var(--gap-2)', '', 'url(a1.png)']) assert.equal(stepNumber(v, 1, 1), null, v);
});

test('specificity follows the CSS rules', () => {
  const cases = { 'button': [0, 0, 1], '.a': [0, 1, 0], '#x .a b': [1, 1, 1], '.a:hover': [0, 2, 0], 'a::before': [0, 0, 2], '[data-x="a.b#c"]': [0, 1, 0], ':where(.a, #b) p': [0, 0, 1], ':is(.a, #b) p': [1, 0, 1], 'li:not(.done, .x.y)': [0, 2, 1], 'li:nth-child(2n + 1)': [0, 1, 1], '*': [0, 0, 0], '.a > .b + c': [0, 2, 1], '.md\\:px-4': [0, 1, 0] };
  for (const [selector, want] of Object.entries(cases)) assert.deepEqual(specificity(selector), want, selector);
});
