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

if (typeof module !== 'undefined') module.exports = { stepNumber, specificity };
