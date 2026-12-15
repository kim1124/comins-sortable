import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, posix } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const peers = {
  react: '>=18.2 <20',
  'react-dom': '>=18.2 <20',
  svelte: '>=5 <6',
  vue: '>=3.5 <4',
};
const peerMeta = Object.fromEntries(
  Object.keys(peers).map((name) => [name, { optional: true }]),
);

function readJson(relativePath) {
  const path = join(root, relativePath);
  assert.equal(existsSync(path), true, `${relativePath} must exist`);
  return JSON.parse(readFileSync(path, 'utf8'));
}

test('declares the approved public package boundary', () => {
  const manifest = readJson('package.json');

  assert.equal(manifest.name, 'comins-sortable');
  assert.match(manifest.version, /^\d+\.\d+\.\d+(?:-[\da-zA-Z.-]+)?$/);
  const lock = readJson('package-lock.json');
  assert.equal(manifest.version, lock.version);
  assert.equal(manifest.version, lock.packages[''].version);
  assert.equal(Object.hasOwn(manifest, 'private'), false);
  assert.equal(manifest.type, 'module');
  assert.equal(manifest.license, 'MIT');
  assert.deepEqual(manifest.publishConfig, { access: 'public' });
  assert.equal(Object.hasOwn(manifest, 'dependencies'), false);
  assert.deepEqual(manifest.peerDependencies, peers);
  assert.deepEqual(manifest.peerDependenciesMeta, peerMeta);
  assert.deepEqual(manifest.files, [
    'dist', 'README.md', 'CHANGELOG.md', 'docs/README.md', 'docs/user', 'docs/ko',
    'docs/playground-preview.md', 'docs/playground-reference.md', 'docs/releases/latest.md',
    `docs/verification/${manifest.version}-local-validation.md`, 'LICENSE',
  ]);
  assert.deepEqual(manifest.sideEffects, ['./dist/styles.css']);
  assert.deepEqual(manifest.exports, {
    '.': {
      types: './dist/index.d.ts',
      import: './dist/index.js',
    },
    './core': {
      types: './dist/core.d.ts',
      import: './dist/core.js',
    },
    './react': {
      types: './dist/react.d.ts',
      import: './dist/react.js',
    },
    './vue': {
      types: './dist/vue.d.ts',
      import: './dist/vue.js',
    },
    './svelte': {
      types: './dist/svelte.d.ts',
      import: './dist/svelte.js',
    },
    './styles.css': './dist/styles.css',
  });
});

test('locks the approved package root and optional peers', () => {
  const manifest = readJson('package.json');
  const lock = readJson('package-lock.json');

  assert.equal(lock.lockfileVersion, 3);
  assert.equal(lock.name, manifest.name);
  assert.equal(lock.version, manifest.version);
  assert.equal(lock.packages[''].name, manifest.name);
  assert.equal(lock.packages[''].version, manifest.version);
  assert.deepEqual(lock.packages[''].peerDependencies, peers);
  assert.deepEqual(lock.packages[''].peerDependenciesMeta, peerMeta);
});

test('records the reviewed source, export, and peer boundaries', async () => {
  const path = join(root, 'package-boundary.mjs');
  assert.equal(existsSync(path), true, 'package-boundary.mjs must exist');

  const boundary = await import(pathToFileURL(path).href);
  assert.deepEqual(boundary.publicExports, {
    '.': 'index',
    './core': 'core',
    './react': 'react',
    './vue': 'vue',
    './svelte': 'svelte',
  });
  assert.deepEqual(boundary.peerRanges, peers);
  assert.equal(boundary.sourceModules.includes('core'), true);
  assert.equal(boundary.sourceModules.includes('core/tree'), true);
  assert.equal(boundary.sourceModules.includes('vanilla/create-sortable'), true);
  assert.equal(boundary.sourceModules.includes('react/SortableArea'), true);
  assert.equal(boundary.sourceModules.includes('vue/SortableArea'), true);
  assert.equal(boundary.sourceModules.includes('svelte/sortable'), true);
  assert.equal(new Set(boundary.sourceModules).size, boundary.sourceModules.length);
});

test('defines package build, test, and typecheck entry points', () => {
  const manifest = readJson('package.json');

  assert.equal(manifest.scripts.build, 'node scripts/build-package.mjs');
  assert.equal(manifest.scripts['check:licenses'], 'node scripts/check-licenses.mjs');
  assert.equal(
    manifest.scripts['check:npm-identity'],
    'node scripts/check-npm-public-identity.mjs',
  );
  assert.equal(
    manifest.scripts['check:npm-profile'],
    'node scripts/check-npm-public-identity.mjs --profile',
  );
  assert.equal(
    manifest.scripts['check:npm-bootstrap'],
    'node scripts/check-npm-public-identity.mjs --bootstrap-version',
  );
  assert.equal(manifest.scripts.typecheck, 'node node_modules/typescript/bin/tsc --noEmit');
  assert.equal(manifest.scripts.test, 'node scripts/run-unit-tests.mjs');
  assert.equal(manifest.scripts['test:types'], 'node node_modules/typescript/bin/tsc -p test/types/tsconfig.json --noEmit && node scripts/check-vue-sfc-types.mjs');
  assert.equal(manifest.scripts['test:consumer'], 'node scripts/consumer-smoke.mjs');
  assert.equal(
    manifest.scripts['test:performance'],
    'playwright test --config=playwright.performance.config.ts',
  );
  assert.equal(
    manifest.scripts['verify:performance'],
    'npm run build && npm run playground:build && npm run test:performance',
  );
  assert.equal(manifest.scripts['verify:package-artifact'], 'node scripts/verify-package-artifact.mjs');
  assert.match(manifest.scripts.verify, /npm run check:licenses/);
  assert.match(manifest.scripts.verify, /npm run test:types/);

  for (const relativePath of [
    'tsconfig.json',
    'tsconfig.build.json',
    'scripts/build-package.mjs',
    'scripts/run-unit-tests.mjs',
    'playwright.performance.config.ts',
  ]) {
    assert.equal(existsSync(join(root, relativePath)), true, `${relativePath} must exist`);
  }
});

test('ships the product guide set and resolves relative links inside the npm package', () => {
  const [pack] = JSON.parse(execFileSync('npm', ['pack', '--dry-run', '--ignore-scripts', '--json'], {
    cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  }));
  const paths = new Set(pack.files.map(({ path }) => path));
  const expected = [
    'README.md', 'CHANGELOG.md', 'docs/README.md',
    'docs/playground-preview.md', 'docs/playground-reference.md',
    'docs/releases/latest.md', `docs/verification/${pack.version}-local-validation.md`,
    ...['ko', 'user'].flatMap((lang) => readdirSync(join(root, 'docs', lang))
      .filter((name) => name.endsWith('.md')).map((name) => `docs/${lang}/${name}`)),
  ];
  for (const file of expected) {
    assert.ok(paths.has(file), `missing package file: ${file}`);
    if (!file.endsWith('.md')) continue;
    const markdown = readFileSync(join(root, file), 'utf8');
    for (const [, href] of markdown.matchAll(/\]\(([^)]+)\)/g)) {
      const [target] = href.split(/[?#]/);
      if (!target || /^[a-z]+:/i.test(target)) continue;
      const resolved = posix.join(posix.dirname(file), target);
      assert.ok(paths.has(resolved), `${file} links outside the package: ${href}`);
      const fragment = href.split('#')[1];
      if (fragment && resolved.endsWith('.md')) {
        const text = readFileSync(join(root, resolved), 'utf8');
        const headings = [...text.matchAll(/^#{1,6} +(.+)$/gm)].map(([, heading]) =>
          heading.toLowerCase().replace(/[^\p{L}\p{N}_ -]/gu, '').replaceAll(' ', '-'));
        assert.ok(headings.includes(decodeURIComponent(fragment)), `${file} has a broken anchor: ${href}`);
      }
    }
  }
  assert.deepEqual([...paths].filter((path) => path.startsWith('docs/')).sort(),
    expected.filter((path) => path.startsWith('docs/')).sort());
});
