import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { checkProject, git, gitExecutable, sourceFingerprint } from '../scripts/project-maintenance.mjs';

const fixturesRoot = path.resolve('.local/governance-tests');
const sourceFiles = ['package.json', 'package-lock.json', 'src/app.ts'];
async function stamp(root, version, source) {
  await writeFile(path.join(root, 'package.json'), JSON.stringify({ name: 'csi-check-fixture', version }));
  await writeFile(path.join(root, 'package-lock.json'), JSON.stringify({ version, packages: { '': { version } } }));
  await writeFile(path.join(root, 'src/app.ts'), source);
  await writeFile(path.join(root, 'AGENTS.md'), `<!-- app-version: ${version} -->\nRead the fixture skill.\n`);
  await writeFile(path.join(root, '.agents/skills/fixture/SKILL.md'), `---\nname: fixture\ndescription: Check fixture behavior for project-maintenance tests.\nmetadata:\n  app-version: "${version}"\n---\nApply only to this test fixture.\n`);
  await writeFile(path.join(root, 'CHANGELOG.md'), `# Changelog\n\n## [${version}] - 2026-11-29\n\n- Fixture behavior updated.\n`);
  const manifest = {
    schemaVersion: 1, instructions: 'AGENTS.md', appVersion: version,
    skills: ['.agents/skills/fixture/SKILL.md'],
    sourceFingerprint: await sourceFingerprint(sourceFiles, file => readFile(path.join(root, file))),
  };
  await writeFile(path.join(root, '.agent'), JSON.stringify(manifest));
}
async function fixture() {
  await mkdir(fixturesRoot, { recursive: true });
  const root = await mkdtemp(path.join(fixturesRoot, 'check-'));
  await mkdir(path.join(root, 'src'), { recursive: true });
  await mkdir(path.join(root, '.agents/skills/fixture'), { recursive: true });
  await stamp(root, '0.1.0', 'export const value = 1;\n');
  git(['init', '-b', 'main'], root);
  git(['add', '-A'], root);
  git(['-c', 'user.name=CSI test fixture', '-c', 'user.email=csi-test@localhost', 'commit', '-m', 'chore: create test baseline'], root);
  return root;
}
async function cleanup(root) {
  const resolved = path.resolve(root);
  if (!resolved.startsWith(fixturesRoot + path.sep)) throw new Error('Refusing cleanup outside the owned test directory');
  await rm(resolved, { recursive: true, force: true });
}

test('a source edit cannot pass merely by refreshing its fingerprint without increasing the version', async () => {
  const root = await fixture();
  try {
    await stamp(root, '0.1.0', 'export const value = 2;\n');
    await assert.rejects(checkProject({ root }), /without a version increase/);
  } finally { await cleanup(root); }
});

test('unstaged guidance updates cannot mask a stale staged snapshot; the synchronized staged update passes', async () => {
  const root = await fixture();
  try {
    await writeFile(path.join(root, 'src/app.ts'), 'export const value = 2;\n');
    git(['add', 'src/app.ts'], root);
    await stamp(root, '0.1.1', 'export const value = 2;\n');
    assert.equal((await checkProject({ root })).version, '0.1.1');
    await assert.rejects(checkProject({ root, staged: true }), /source changed after guidance review/);
    git(['add', '-A'], root);
    assert.equal((await checkProject({ root, staged: true })).version, '0.1.1');
  } finally { await cleanup(root); }
});

test('staged local secrets are rejected even when the application snapshot is otherwise valid', async () => {
  const root = await fixture();
  try {
    await writeFile(path.join(root, '.env'), 'TEST_FIXTURE=not-a-real-secret\n');
    git(['add', '.env'], root);
    await assert.rejects(checkProject({ root, staged: true }), /private\/generated file/);
  } finally { await cleanup(root); }
});

test('a stale skill marker is rejected before a new application version is accepted', async () => {
  const root = await fixture();
  try {
    await stamp(root, '0.1.1', 'export const value = 2;\n');
    const skillPath = path.join(root, '.agents/skills/fixture/SKILL.md');
    await writeFile(skillPath, (await readFile(skillPath, 'utf8')).replace('app-version: "0.1.1"', 'app-version: "0.1.0"'));
    await assert.rejects(checkProject({ root }), /review marker/);
  } finally { await cleanup(root); }
});

test('the update command synchronizes an actual version increase and changelog without committing', async () => {
  const root = await fixture();
  try {
    await mkdir(path.join(root, 'scripts'));
    await writeFile(path.join(root, 'scripts/project-maintenance.mjs'), await readFile(new URL('../scripts/project-maintenance.mjs', import.meta.url)));
    const run = spawnSync(process.execPath, ['scripts/project-maintenance.mjs', 'update', '--bump', 'patch', '--summary', 'Add fixture behavior', '--reviewed'], {
      cwd: root, encoding: 'utf8', windowsHide: true,
      env: { ...process.env, PATH: `${path.dirname(gitExecutable)}${path.delimiter}${process.env.PATH ?? ''}` },
    });
    assert.equal(run.status, 0, run.stderr);
    const updated = await checkProject({ root });
    assert.equal(updated.version, '0.1.1');
    assert.ok((await readFile(path.join(root, 'CHANGELOG.md'), 'utf8')).includes('- Add fixture behavior'));
    assert.equal(git(['rev-list', '--count', 'HEAD'], root).trim(), '1', 'Updating project metadata must not create a commit');
  } finally { await cleanup(root); }
});
