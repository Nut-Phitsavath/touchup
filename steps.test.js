const test = require('node:test');
const assert = require('node:assert');
const { stepNumber, specificity, stepClass, retune, sidePart, setSide, shortSides, dragLength, sideClass, dragClass, newSize, spacingBody } = require('./steps');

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

test('a side knows which number sets it, and which sides move along', () => {
  const sides = (...args) => sidePart(...args)?.sides;
  assert.deepEqual(sides('padding', '24px', 'left'), ['top', 'right', 'bottom', 'left']);
  assert.deepEqual(sidePart('padding', '12px 24px', 'left'), { text: '24px', start: 5, end: 9, sides: ['right', 'left'] });
  assert.deepEqual(sides('padding', '1px 2px 3px', 'left'), ['right', 'left']);
  assert.deepEqual(sides('margin', '1px 2px 3px 4px', 'left'), ['left']);
  assert.deepEqual(sides('padding-left', '24px', 'left'), ['left']);
  assert.equal(sidePart('padding-left', '24px', 'top'), null);
  assert.equal(sidePart('padding', 'calc(1px + 2px) 8px', 'left').text, '8px');
  assert.equal(sidePart('margin', '0 auto', 'left').text, 'auto');
  assert.deepEqual(sides('gap', '8px', 'row'), ['row', 'column']);
  assert.deepEqual(sides('gap', '8px 4px', 'column'), ['column']);
  assert.deepEqual(sides('row-gap', '8px', 'row'), ['row']);
  assert.deepEqual(sides('max-width', '420px', 'width'), ['width']);
  assert.equal(sidePart('max-width', '420px', 'height'), null);
  assert.equal(sidePart('color', 'red', 'left'), null);
  assert.equal(sidePart('padding', '1px 2px 3px 4px 5px', 'left'), null);
});

test('logical sides follow the direction of the text', () => {
  assert.deepEqual(sidePart('margin-inline-start', '8px', 'left').sides, ['left']);
  assert.equal(sidePart('margin-inline-start', '8px', 'left', true), null);
  assert.deepEqual(sidePart('margin-inline-start', '8px', 'right', true).sides, ['right']);
  assert.deepEqual(sidePart('padding-inline', '8px', 'left').sides, ['left', 'right']);
  assert.equal(sidePart('padding-inline', '8px 4px', 'right', true).text, '8px');
  assert.deepEqual(sidePart('padding-block', '8px 4px', 'bottom').sides, ['bottom']);
});

test('setting a side keeps the rest, and alone splits it off', () => {
  assert.equal(setSide('padding', '12px 24px', 'left', '30px'), '12px 30px');
  assert.equal(setSide('padding', '24px', 'left', '30px', true), '24px 24px 24px 30px');
  assert.equal(setSide('padding', '12px 24px', 'left', '30px', true), '12px 24px 12px 30px');
  assert.equal(setSide('padding', '1px 2px 3px 4px', 'top', '9px', true), '9px 2px 3px 4px');
  assert.equal(setSide('gap', '8px', 'column', '14px', true), '8px 14px');
  assert.equal(setSide('padding-inline', '8px', 'left', '14px', true, true), '8px 14px');
  assert.equal(setSide('padding', '12px 24px !important', 'top', '14px'), '14px 24px !important');
  assert.equal(setSide('padding', '24px !important', 'left', '30px', true), '24px 24px 24px 30px !important');
});

test('a drag keeps the unit', () => {
  assert.equal(dragLength('24px', 6, 1, 0), '30px');
  assert.equal(dragLength('1.5rem', 2, 16, 0), '1.625rem');
  assert.equal(dragLength('50%', -12, 9.6, 0), '48.8%');
  assert.equal(dragLength('0', 5, 1, 0), '5px');
  assert.equal(dragLength('4px', -9, 1, 0), '0px');
  assert.equal(dragLength('4px', -9, 1, -Infinity), '-5px');
  for (const fixed of ['auto', 'var(--gap)', 'calc(1px + 2px)', 'clamp(1px, 2vw, 9px)', '1.5', '2vw']) assert.equal(dragLength(fixed, 5, 1, 0), null);
});

test('spacing and size classes: what they set, and steps through 0', () => {
  assert.deepEqual(sideClass('md:px-4'), { kind: 'padding', sides: ['right', 'left'], text: '4', free: false });
  assert.deepEqual(sideClass('-mt-2'), { kind: 'margin', sides: ['top'], text: '-2', free: false });
  assert.deepEqual(sideClass('gap-x-3').sides, ['column']);
  assert.deepEqual(sideClass('ps-3').sides, ['left']);
  assert.deepEqual(sideClass('ps-3', true).sides, ['right']);
  assert.deepEqual(sideClass('pl-[13px]'), { kind: 'padding', sides: ['left'], text: '13px', free: true });
  assert.deepEqual(sideClass('max-w-105'), { kind: 'size', sides: ['width'], text: '105', free: false });
  assert.equal(sideClass('mx-auto').text, 'auto');
  assert.equal(sideClass('w-full').text, 'full');
  for (const other of ['placeholder-red-500', 'text-lg', 'flex', 'min-content', 'whitespace-nowrap', 'p']) assert.equal(sideClass(other), null, other);
  assert.equal(dragClass('px-4', 1), 'px-5');
  assert.equal(dragClass('md:mt-1', -2), 'md:-mt-1');
  assert.equal(dragClass('-mt-1', 2), 'mt-1');
  assert.equal(dragClass('p-1', -4), 'p-0');
  assert.equal(dragClass('gap-2.5', 1), 'gap-3.5');
  assert.equal(dragClass('p-[13px]', 3), 'p-[16px]');
  assert.equal(dragClass('max-w-105', -15), 'max-w-90');
  for (const fixed of ['mx-auto', 'w-full', 'max-w-md', 'w-1/2', 'p-px', 'p-(--gap)', 'p-[var(--gap)]']) assert.equal(dragClass(fixed, 1), null, fixed);
});

test('a new size never cuts words off, and can still shrink on a phone', () => {
  assert.equal(newSize('width', 300, 420), 'max-width');
  assert.equal(newSize('width', 500, 420), 'min-width');
  assert.equal(newSize('height', 40, 52), 'min-height');
  assert.equal(newSize('height', 60, 52), 'min-height');
});

test('a class Tailwind has not made yet can be shown', () => {
  assert.equal(spacingBody('pl-5'), 'padding-left: calc(var(--spacing, 0.25rem) * 5);');
  assert.equal(spacingBody('-mt-2'), 'margin-top: calc(var(--spacing, 0.25rem) * -2);');
  assert.equal(spacingBody('gap-x-3'), 'column-gap: calc(var(--spacing, 0.25rem) * 3);');
  assert.equal(spacingBody('max-w-90'), 'max-width: calc(var(--spacing, 0.25rem) * 90);');
  assert.equal(spacingBody('px-[1px]'), 'padding-right: 1px; padding-left: 1px;');
  for (const other of ['text-lg', 'mx-auto', 'max-w-md']) assert.equal(spacingBody(other), null);
});

test('sides that say the same are written once', () => {
  const cases = { '4px auto 4px auto': '4px auto', '4px 0 4px auto': '4px 0 4px auto', '1px 2px 3px 2px': '1px 2px 3px', '0 0 0 0': '0', 'auto auto': 'auto', '4px auto': '4px auto', 'calc(1px + 2px) 0 calc(1px + 2px) 0': 'calc(1px + 2px) 0', '4px auto 4px auto !important': '4px auto !important' };
  for (const [long, short] of Object.entries(cases)) assert.equal(shortSides(long), short);
});
