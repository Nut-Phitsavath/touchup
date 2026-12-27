const test = require('node:test');
const assert = require('node:assert');
const { stepNumber, specificity, stepClass, retune } = require('./steps');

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

test('a class moves one place on its own scale', () => {
  const steps = [
    ['py-2.5', 1, 'py-3.5'], ['md:px-4', 1, 'md:px-5'], ['p-0', -1, 'p-0'], ['-mt-2', 1, '-mt-1'], ['h-12', 10, 'h-22'], ['p-2', 0.1, 'p-2.5'], ['gap-100', 1, 'gap-101'], ['translate-x-100', -1, 'translate-x-99'],
    ['text-lg', 1, 'text-xl'], ['text-base', -1, 'text-sm'], ['text-9xl', 1, 'text-9xl'], ['hover:text-sm', 10, 'hover:text-base'], ['rounded-md', 1, 'rounded-lg'], ['rounded-t-lg', -1, 'rounded-t-md'], ['font-medium', 1, 'font-semibold'], ['leading-tight', 1, 'leading-snug'],
    ['bg-emerald-800', -1, 'bg-emerald-700'], ['bg-red-50', 1, 'bg-red-100'], ['border-t-red-950', 1, 'border-t-red-950'], ['text-amber-800/70', 1, 'text-amber-900/70'],
    ['text-[10px]', 1, 'text-[11px]'], ['w-[calc(100%-2rem)]', 1, 'w-[calc(101%-2rem)]'],
    ['flex', 1, 'flex'], ['w-1/2', 1, 'w-1/2'], ['bg-[#101010]', 1, 'bg-[#101010]'], ['text-center', 1, 'text-center'],
  ];
  for (const [from, by, to] of steps) assert.equal(stepClass(from, by), to, `${from} ${by}`);
});

test('the CSS of a class the page has not got yet is made from that of the class it replaces', () => {
  const is = (css, from, to, wanted) => assert.equal(retune(css, from, to), wanted, `${from} ${to}`);
  is('padding-inline: calc(var(--spacing) * 4);', 'px-4', 'px-5', 'padding-inline: calc(var(--spacing) * 5);');
  is('padding-inline: calc(var(--spacing) * 4);', 'px-4', 'px-[18px]', 'padding-inline: 18px;');
  is('padding-left: 1rem; padding-right: 1rem;', 'md:px-4', 'md:px-5', 'padding-left: 1.25rem; padding-right: 1.25rem;');
  is('min-height: 52px;', 'min-h-[52px]', 'min-h-[60px]', 'min-height: 60px;');
  is('width: calc(100% - 2rem);', 'w-[calc(100%-2rem)]', 'w-12', null);
  is('font-size: var(--text-lg); line-height: var(--tw-leading, var(--text-lg--line-height));', 'text-lg', 'text-xl', 'font-size: var(--text-xl); line-height: var(--tw-leading, var(--text-xl--line-height));');
  is('background-color: var(--color-red-50);', 'bg-red-50', 'bg-emerald-700', 'background-color: var(--color-emerald-700);');
  is('color: color-mix(in oklab, var(--color-amber-800) 70%, transparent);', 'text-amber-800/70', 'text-amber-900/70', 'color: color-mix(in oklab, var(--color-amber-900) 70%, transparent);');
  is('opacity: 50%;', 'opacity-50', 'opacity-51', 'opacity: 51%;');
  is('display: flex;', 'flex', 'grid', null);
  is('padding: 1rem;', 'p-4', 'hover:p-5', null);
  is('padding: 1rem;', 'p-4', 'm-5', null);
});
