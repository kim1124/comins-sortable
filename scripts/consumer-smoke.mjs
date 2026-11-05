import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { access, cp, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptsRoot = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = dirname(scriptsRoot);
const temporaryRoot = await mkdtemp(join(tmpdir(), 'comins-sortable-consumer-'));
const npmEnvironment = {
  ...process.env,
  npm_config_cache: join(temporaryRoot, 'npm-cache'),
  npm_config_logs_dir: join(temporaryRoot, 'npm-logs'),
};

await mkdir(npmEnvironment.npm_config_cache, { recursive: true });
await mkdir(npmEnvironment.npm_config_logs_dir, { recursive: true });

try {
  const providedTarball = process.argv[2];
  assert.equal(typeof providedTarball, 'string', 'exact package artifact is required');
  const tarballPath = resolve(repositoryRoot, providedTarball);
  assert.match(tarballPath, /\.tgz$/, 'package artifact must be a .tgz file');
  await access(tarballPath);

  const frameworkPeers = ['react', 'react-dom', 'vue', 'svelte'];
  const isolatedConsumers = [
    { name: 'peerless', peers: [], entries: ['comins-sortable', 'comins-sortable/core', 'comins-sortable/svelte'] },
    { name: 'react-only', peers: ['react@18.2.0', 'react-dom@18.2.0'], entries: ['comins-sortable/react'] },
    { name: 'vue-only', peers: ['vue@3.5.0'], entries: ['comins-sortable/vue'] },
  ];
  for (const consumer of isolatedConsumers) {
    const isolatedRoot = join(temporaryRoot, consumer.name);
    await mkdir(isolatedRoot);
    await writeFile(join(isolatedRoot, 'package.json'), JSON.stringify({
      name: `comins-sortable-consumer-${consumer.name}`, private: true, type: 'module',
    }));
    execFileSync('npm', [
      'install', '--ignore-scripts', '--no-audit', '--no-fund', '--no-package-lock',
      tarballPath, ...consumer.peers,
    ], { cwd: isolatedRoot, env: npmEnvironment, stdio: 'inherit' });

    const forbiddenPeers = frameworkPeers.filter((peer) => !consumer.peers.some((spec) => spec.startsWith(`${peer}@`)));
    const installedTree = JSON.parse(execFileSync('npm', ['ls', '--all', '--json'], {
      cwd: isolatedRoot, env: npmEnvironment, encoding: 'utf8',
    }));
    const checkInstalledPeers = (tree) => {
      for (const [name, dependency] of Object.entries(tree.dependencies ?? {})) {
        // npm ls may represent a missing optional peer with an empty object.
        const installed = typeof dependency.version === 'string' || typeof dependency.resolved === 'string';
        assert.ok(!installed || !forbiddenPeers.includes(name), `${consumer.name}: unnecessary peer ${name} was installed`);
        checkInstalledPeers(dependency);
      }
    };
    checkInstalledPeers(installedTree);

    const isolatedSmokePath = join(isolatedRoot, 'smoke.mjs');
    await writeFile(isolatedSmokePath, `import assert from 'node:assert/strict';
for (const name of ['window', 'document', 'HTMLElement']) {
  assert.equal(typeof globalThis[name], 'undefined', 'runtime import must run without DOM globals');
}
for (const entry of ${JSON.stringify(consumer.entries)}) {
  const namespace = await import(entry);
  assert.ok(Object.keys(namespace).length > 0, entry + ' must expose its runtime API');
}
for (const peer of ${JSON.stringify(forbiddenPeers)}) {
  assert.throws(() => import.meta.resolve(peer), { code: 'ERR_MODULE_NOT_FOUND' });
}
process.stdout.write(${JSON.stringify(`Isolated ${consumer.name} runtime import passed (no DOM globals).\n`)});
`);
    execFileSync(process.execPath, [isolatedSmokePath], {
      cwd: isolatedRoot, env: npmEnvironment, stdio: 'inherit',
    });
  }

  const consumerRoot = join(temporaryRoot, 'consumer');
  await mkdir(consumerRoot);
  await writeFile(
    join(consumerRoot, 'package.json'),
    JSON.stringify({ name: 'comins-sortable-consumer-smoke', private: true, type: 'module' }),
  );

  execFileSync(
    'npm',
    [
      'install',
      '--ignore-scripts',
      '--no-audit',
      '--no-fund',
      '--no-package-lock',
      tarballPath,
      'react@18.2.0',
      'react-dom@18.2.0',
      'svelte@5.0.0',
      'vue@3.5.0',
    ],
    { cwd: consumerRoot, env: npmEnvironment, stdio: 'inherit' },
  );

  const sfcRoot = join(consumerRoot, 'vue-sfc');
  await cp(join(repositoryRoot, 'test/types/vue-sfc'), sfcRoot, { recursive: true });
  const checkSfc = () => execFileSync(process.execPath, [join(scriptsRoot, 'check-vue-sfc-types.mjs'), sfcRoot], {
    cwd: consumerRoot, env: npmEnvironment, stdio: 'inherit',
  });
  checkSfc(); // Minimum supported Vue peer, installed from the exact package artifact.
  const developmentVue = JSON.parse(await readFile(join(repositoryRoot, 'node_modules/vue/package.json'), 'utf8')).version;
  execFileSync('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund', '--no-package-lock', `vue@${developmentVue}`], {
    cwd: consumerRoot, env: npmEnvironment, stdio: 'inherit',
  });
  checkSfc();

  const smokePath = join(consumerRoot, 'smoke.mjs');
  await writeFile(
    smokePath,
    `import assert from 'node:assert/strict';
import * as root from 'comins-sortable';
import * as core from 'comins-sortable/core';
import * as react from 'comins-sortable/react';
import * as vue from 'comins-sortable/vue';
import * as svelte from 'comins-sortable/svelte';

for (const entry of [root, core, react, vue, svelte]) {
  assert.ok(Object.keys(entry).length > 0);
}
assert.match(import.meta.resolve('comins-sortable/styles.css'), /^file:/);
process.stdout.write('Consumer package smoke check passed.\\n');
`,
  );
  execFileSync(process.execPath, [smokePath], {
    cwd: consumerRoot,
    env: npmEnvironment,
    stdio: 'inherit',
  });
} finally {
  await rm(temporaryRoot, { force: true, recursive: true });
}
