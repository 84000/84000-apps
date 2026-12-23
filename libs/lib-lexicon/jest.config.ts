// `postgres` ships as ESM, so it is transformed like the shared preset's ESM
// dependencies. Kept to this project: it is the only one that loads it.
const esmDeps = ['uuid', 'sanitize-html', 'htmlparser2', 'postgres'];

export default {
  displayName: 'lib-lexicon',
  preset: '../../jest.preset.js',
  transform: {
    // Pure TypeScript with no JSX and no browser APIs, so tests are compiled
    // for the running Node.
    '^.+\\.[tj]s$': [
      'babel-jest',
      {
        presets: [
          ['@babel/preset-env', { targets: { node: 'current' } }],
          '@babel/preset-typescript',
        ],
      },
    ],
  },
  // Same shape as the preset's pattern; see jest.preset.js for why.
  transformIgnorePatterns: [
    `^(?:(?!/node_modules/).)*/node_modules/(?!(?:.*/)?(?:${esmDeps.join('|')})/)`,
    '\\.pnp\\.[^\\/]+$',
  ],
  moduleFileExtensions: ['ts', 'js'],
  testEnvironment: 'node',
  coverageDirectory: '../../coverage/libs/lib-lexicon',
};
