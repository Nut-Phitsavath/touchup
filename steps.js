// Small rules about CSS values and selectors that the box needs inside the page. pickerSource.js puts them there; steps.test.js runs them under node.

// The number at the caret changed by `by`: { value, start, end } with where it now is, or null. Digits in a colour, a name or a url aren't numbers.
function stepNumber(value, caret, by) {
  const numbers = [...value.matchAll(/#[\da-f]+|url\([^)]*\)|"[^"]*"|'[^']*'|-*[a-z_][\w-]*|(-?\d*\.?\d+)/gi)].filter((m) => m[1]);
  const m = numbers.find((n) => caret <= n.index + n[0].length) || numbers.at(-1);
  if (!m) return null;
  // 1.6 + 0.1 is 1.7000000000000002 without the rounding.
  const next = String(+(+m[0] + by).toFixed(3));
  return { value: value.slice(0, m.index) + next + value.slice(m.index + m[0].length), start: m.index, end: m.index + next.length };
}

const compareSpecificity = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
const splitSelectors = (list) => {
  const parts = [''];
  let depth = 0;
  for (const m of list.matchAll(/\\[\s\S]|"[^"]*"|'[^']*'|[\s\S]/g)) {
    if (/[([]/.test(m[0])) depth++;
    else if (/[)\]]/.test(m[0])) depth--;
    if (m[0] === ',' && depth === 0) parts.push('');
    else parts[parts.length - 1] += m[0];
  }
  return parts.map((p) => p.trim());
};

// [ids, classes, tags] of one selector without commas at its top level.
function specificity(selector) {
  const sum = [0, 0, 0];
  let i = 0;
  const read = (re) => {
    re.lastIndex = i;
    const m = re.exec(selector);
    if (m) i = re.lastIndex;
    return m;
  };
  const NAME = String.raw`(?:\\[\s\S]|[\w\u0080-\uffff-])+`;
  while (i < selector.length) {
    if (read(new RegExp(`#${NAME}`, 'y'))) sum[0]++;
    else if (read(new RegExp(`\\.${NAME}`, 'y')) || read(/\[(?:"[^"]*"|'[^']*'|[^\]])*\]/y)) sum[1]++;
    else if (read(/::[\w-]+(?:\([^)]*\))?/y)) sum[2]++;
    else {
      const pseudo = read(/:([\w-]+)/y);
      if (pseudo) {
        let inner = '';
        if (selector[i] === '(') {
          let depth = 0;
          const from = i;
          do {
            if (selector[i] === '(') depth++;
            else if (selector[i] === ')') depth--;
            i++;
          } while (depth && i < selector.length);
          inner = selector.slice(from + 1, i - 1);
        }
        if (/^(?:is|not|has|matches)$/i.test(pseudo[1])) {
          const most = splitSelectors(inner).map(specificity).sort(compareSpecificity).at(-1);
          most.forEach((n, k) => (sum[k] += n));
        } else if (!/^where$/i.test(pseudo[1])) sum[1]++;
      } else if (read(new RegExp(NAME, 'y'))) sum[2]++;
      else i++;
    }
  }
  return sum;
}

// Tailwind's named scales. No CSS is kept here: what a class does is read from the page.
const SIZES = ['3xs', '2xs', 'xs', 'sm', 'md', 'lg', 'xl', '2xl', '3xl', '4xl', '5xl', '6xl', '7xl'];
const CORNERS = ['none', 'xs', 'sm', 'md', 'lg', 'xl', '2xl', '3xl', '4xl', 'full'];
const SCALES = [
  [/^text-$/, ['xs', 'sm', 'base', 'lg', 'xl', '2xl', '3xl', '4xl', '5xl', '6xl', '7xl', '8xl', '9xl']],
  [/^rounded-(?:[trblse]{1,2}-)?$/, CORNERS],
  [/^shadow-$/, ['2xs', 'xs', 'sm', 'md', 'lg', 'xl', '2xl']],
  [/^(?:max-|min-)?w-$/, SIZES],
  [/^font-$/, ['thin', 'extralight', 'light', 'normal', 'medium', 'semibold', 'bold', 'extrabold', 'black']],
  [/^leading-$/, ['none', 'tight', 'snug', 'normal', 'relaxed', 'loose']],
  [/^tracking-$/, ['tighter', 'tight', 'normal', 'wide', 'wider', 'widest']],
  // A shade follows the name of a colour. In scroll-mt-100 or translate-x-100 the number is a size.
  [/^(?:bg|text|border(?:-[trblxyse])?|ring|fill|stroke|outline|divide|from|via|to|accent|caret|decoration|shadow|placeholder)-(?!opacity|offset|spacing)[a-z]{3,}-$/, ['50', '100', '200', '300', '400', '500', '600', '700', '800', '900', '950']],
];
// "md:hover:" + "bg-red-500" + "/70"
const classParts = (name) => {
  const [, variants, base, opacity = ''] = /^((?:(?:\[[^\]]*\]|[^:[\]])*:)*)(.*?)(\/[\w.%]+|\/\[[^\]]*\])?$/.exec(name);
  return { variants, base, opacity };
};

// The class one place up or down its scale, or the same one when it has none. Shift and Alt (by 10, 0.1) only count for sizes.
function stepClass(name, by) {
  const { variants, base, opacity } = classParts(name);
  const free = /^(.*-\[)(.*)\]$/.exec(base);
  if (free) {
    const next = stepNumber(free[2], 0, by);
    return next ? `${variants}${free[1]}${next.value}]${opacity}` : name;
  }
  const cut = base.lastIndexOf('-') + 1;
  const root = base.slice(0, cut);
  const value = base.slice(cut);
  for (const [of, scale] of SCALES) {
    const at = of.test(root) ? scale.indexOf(value) : -1;
    if (at >= 0) return `${variants}${root}${scale[Math.max(0, Math.min(scale.length - 1, at + Math.sign(by)))]}${opacity}`;
  }
  // w-1/2 is a fraction, not an opacity.
  if (!root || opacity || !/^\d*\.?\d+$/.test(value)) return name;
  const minus = root.startsWith('-');
  // Tailwind's sizes go by halves at the smallest.
  const size = (minus ? -value : +value) + (Math.abs(by) < 1 ? Math.sign(by) / 2 : by);
  return `${variants}${root}${minus ? Math.max(0, -size) : Math.max(0, size)}`;
}

// The declarations for class `to`, made from those of class `from`, or null when they don't show how.
// Tailwind only puts the classes in the page that the code already uses, so a new one has no CSS until it is saved.
function retune(css, from, to) {
  const a = classParts(from);
  const b = classParts(to);
  if (a.variants !== b.variants || a.opacity !== b.opacity) return null;
  const inner = (v) => /^\[(.*)\]$/.exec(v)?.[1].replaceAll('_', ' ');
  const escaped = (v) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  for (let i = a.base.indexOf('-') + 1; i > 0; i = a.base.indexOf('-', i) + 1) {
    if (!b.base.startsWith(a.base.slice(0, i))) return null;
    const old = a.base.slice(i);
    const next = b.base.slice(i);
    const [oldFree, nextFree] = [inner(old), inner(next)];
    if (!next) return null;
    const isNumber = /^\d*\.?\d+$/;
    const swap = (pattern, text) => (pattern.test(css) ? css.replace(new RegExp(pattern, 'g'), text) : null);
    let made = null;
    if (oldFree !== undefined) made = nextFree !== undefined && css.includes(oldFree) ? css.replaceAll(oldFree, nextFree) : null;
    else if (isNumber.test(old) && (nextFree !== undefined || isNumber.test(next))) {
      made = swap(new RegExp(String.raw`calc\(var\(--spacing\) \* ${escaped(old)}\)`), nextFree ?? `calc(var(--spacing) * ${next})`)
        ?? swap(new RegExp(String.raw`(?<![\w.#-])${escaped(String(old / 4))}rem\b`), nextFree ?? `${next / 4}rem`)
        ?? swap(new RegExp(String.raw`(?<![\w.#-])${escaped(old)}${nextFree === undefined ? '' : '(?:px|%)?'}(?![\d.])`), nextFree ?? next);
    } else if (nextFree !== undefined) made = swap(new RegExp(String.raw`var\(--[\w-]*-${escaped(old)}\)`), nextFree);
    else made = swap(new RegExp(String.raw`(var\(--(?:[\w-]*-)?)${escaped(old)}(?=[),-])`), `$1${next}`);
    if (made) return made;
  }
  return null;
}

if (typeof module !== 'undefined') module.exports = { stepNumber, specificity, stepClass, retune };
