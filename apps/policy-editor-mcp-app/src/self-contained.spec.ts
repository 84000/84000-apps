import {
  dropPreloadMarkers,
  escapeScriptClose,
  inlinedScript,
  selfContainedProblems,
} from './self-contained';

const font = "@font-face{src:url('data:font/woff2;base64,AAAA')}";
const page = ({ head = '', css = font, js = 'run()' } = {}) =>
  `<html><head>${head}<style>${css}</style><script type="module">${js}</script></head><body></body></html>`;

describe('escapeScriptClose', () => {
  it('escapes </script in any case', () => {
    expect(escapeScriptClose('a("</script>", "</SCRIPT >")')).toBe(
      'a("<\\/script>", "<\\/SCRIPT >")',
    );
  });
});

describe('dropPreloadMarkers', () => {
  it('replaces hashed and bare markers whole', () => {
    const hash = '77db7e75b2ad8ec256407bb66ed6f610';
    expect(
      dropPreloadMarkers(
        `p(f,__VITE_PRELOAD__${hash},import.meta.url);p(g,__VITE_PRELOAD__)`,
      ),
    ).toBe('p(f,void 0,import.meta.url);p(g,void 0)');
  });
});

describe('inlinedScript', () => {
  it('returns the first script body', () => {
    expect(inlinedScript(page({ js: 'a();b()' }))).toBe('a();b()');
  });

  it('is empty without a script', () => {
    expect(inlinedScript('<html></html>')).toBe('');
  });
});

describe('selfContainedProblems', () => {
  it('accepts an inlined page', () => {
    expect(selfContainedProblems(page())).toEqual([]);
  });

  it.each([
    [
      'an unescaped </SCRIPT',
      page({ js: 'x("</SCRIPT>")' }),
      'one inlined script',
    ],
    [
      'an escaped one, once fixed',
      page({ js: escapeScriptClose('x("</SCRIPT>")') }),
      undefined,
    ],
    [
      'a <script> string inside the JS, as React DOM ships',
      page({ js: escapeScriptClose('x("<script></script>")') }),
      undefined,
    ],
    [
      'a second script tag',
      `${page()}<script>y()</script>`,
      'one inlined script',
    ],
    ['a <link>', page({ head: '<link rel="stylesheet">' }), 'a <link>'],
    [
      'a remote url()',
      page({ css: `${font} a{background:url(https://x/y.png)}` }),
      'the CSS loads https://x/y.png',
    ],
    ['an @import', page({ css: `@import "x.css"; ${font}` }), 'an @import'],
    ['a missing font', page({ css: 'a{color:red}' }), 'Monlam font'],
  ])('flags %s', (_case, html, problem) => {
    const problems = selfContainedProblems(html);
    if (problem) expect(problems.join('; ')).toContain(problem);
    else expect(problems).toEqual([]);
  });
});
