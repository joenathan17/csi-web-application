import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));
export const gitExecutable = existsSync(path.join(projectRoot, '.tools/git/cmd/git.exe'))
  ? path.join(projectRoot, '.tools/git/cmd/git.exe') : 'git';
export function git(args, root = projectRoot, optional = false) {
  const result = spawnSync(gitExecutable, args, { cwd: root, encoding: 'utf8', windowsHide: true });
  if (result.error || result.status !== 0) {
    if (optional) return null;
    throw new Error(result.stderr?.trim() || result.error?.message || `Git failed: ${args[0]}`);
  }
  return result.stdout;
}

const excludedDirectories = new Set(['.git', '.tools', '.local', 'node_modules', 'dist', 'coverage', '.agents', 'docs']);
export function isSource(file) {
  if (file.split('/').some(part => excludedDirectories.has(part))) return false;
  if (file === '.env.example') return true;
  if (file === '.agent' || file === 'AGENTS.md' || file.endsWith('.md')) return false;
  if (file === '.env' || file.startsWith('.env.') || file.endsWith('.log')) return false;
  return true;
}
export function isForbidden(file) {
  return file.split('/').some(part => ['.tools', '.local', 'node_modules', 'dist', 'coverage'].includes(part))
    || (/(^|\/)\.env(?:\.|$)/.test(file) && file !== '.env.example')
    || /\.(pem|key|pfx|p12|credential\.xml)$/i.test(file);
}
async function walk(root, directory = '') {
  const result = [];
  for (const entry of await readdir(path.join(root, directory), { withFileTypes: true })) {
    const relative = directory ? `${directory}/${entry.name}` : entry.name;
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) {
      if (!excludedDirectories.has(entry.name)) result.push(...await walk(root, relative));
    } else if (isSource(relative)) result.push(relative);
  }
  return result.sort();
}
const normalized = (data) => {
  const buffer = Buffer.isBuffer(data) ? data : Buffer.from(data);
  return buffer.includes(0) ? buffer : Buffer.from(buffer.toString('utf8').replace(/\r\n/g, '\n'));
};
export async function sourceFingerprint(files, read) {
  const hash = createHash('sha256');
  for (const file of [...files].filter(isSource).sort()) {
    const bytes = normalized(await read(file));
    hash.update(`${file}\0${bytes.length}\0`);
    hash.update(bytes);
  }
  return hash.digest('hex');
}
function versionParts(value) {
  if (!/^\d+\.\d+\.\d+$/.test(value)) throw new Error(`Expected major.minor.patch version, received ${value}`);
  return value.split('.').map(Number);
}
function isNewer(version, previous) {
  const a = versionParts(version);
  const b = versionParts(previous);
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return a[i] > b[i];
  }
  return false;
}
function validateSkill(content, file, version) {
  const match = content.replace(/\r\n/g, '\n').match(/^---\n([\s\S]*?)\n---(?:\n|$)/);
  if (!match) throw new Error(`${file}: missing YAML frontmatter`);
  const data = parse(match[1]);
  const allowed = ['name', 'description', 'license', 'allowed-tools', 'metadata'];
  if (!data || typeof data !== 'object' || Object.keys(data).some(key => !allowed.includes(key))) {
    throw new Error(`${file}: unsupported skill frontmatter`);
  }
  if (typeof data.name !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(data.name) || data.name.length > 64 || data.name !== file.split('/').at(-2)) {
    throw new Error(`${file}: skill name must match its folder in lowercase hyphen form`);
  }
  if (typeof data.description !== 'string' || !data.description.trim() || data.description.length > 1024 || /[<>]/.test(data.description)) {
    throw new Error(`${file}: invalid skill description`);
  }
  if (/^\s*\[TODO:[^\n]*\]\s*$/m.test(content)) throw new Error(`${file}: unfinished scaffold`);
  if (data.metadata?.['app-version'] !== version) throw new Error(`${file}: review marker must be ${version}`);
}
async function validateBaseline(read, root) {
  const pkg = JSON.parse(await read('package.json'));
  const previous = git(['show', 'HEAD:package.json'], root, true);
  const priorManifest = git(['show', 'HEAD:.agent'], root, true);
  return { pkg, previous: previous ? JSON.parse(previous) : null, priorManifest: priorManifest ? JSON.parse(priorManifest) : null };
}
export async function checkProject({ root = projectRoot, staged = false } = {}) {
  const files = staged ? git(['ls-files', '-z'], root).split('\0').filter(Boolean) : await walk(root);
  const read = staged
    ? async file => {
      const result = spawnSync(gitExecutable, ['show', `:${file}`], { cwd: root, windowsHide: true, maxBuffer: 20 * 1024 * 1024 });
      if (result.status !== 0) throw new Error(`Missing staged project file: ${file}`);
      return result.stdout;
    }
    : file => readFile(path.join(root, file));
  if (staged) for (const file of files) if (isForbidden(file)) throw new Error(`Remove private/generated file from the Git index: ${file}`);
  const manifest = JSON.parse(await read('.agent'));
  const { pkg, previous, priorManifest } = await validateBaseline(read, root);
  versionParts(pkg.version);
  const lock = JSON.parse(await read('package-lock.json'));
  if (manifest.schemaVersion !== 1 || manifest.instructions !== 'AGENTS.md') throw new Error('Invalid .agent schema or instruction entrypoint');
  if (manifest.appVersion !== pkg.version || lock.version !== pkg.version || lock.packages?.['']?.version !== pkg.version) {
    throw new Error('Package, lockfile, and .agent versions differ; run project:update after reviewing guidance');
  }
  const instructions = (await read('AGENTS.md')).toString();
  if (!instructions.includes(`<!-- app-version: ${pkg.version} -->`)) throw new Error('AGENTS.md review marker is stale');
  if (!Array.isArray(manifest.skills) || !manifest.skills.length || new Set(manifest.skills).size !== manifest.skills.length) throw new Error('.agent must register distinct project skills');
  const discoveredSkills = staged
    ? files.filter(file => /^\.agents\/skills\/[^/]+\/SKILL\.md$/.test(file))
    : (await readdir(path.join(root, '.agents/skills'), { withFileTypes: true }))
      .filter(entry => entry.isDirectory()).map(entry => `.agents/skills/${entry.name}/SKILL.md`);
  for (const file of discoveredSkills) if (!manifest.skills.includes(file)) throw new Error(`Register the new project skill in .agent: ${file}`);
  for (const file of manifest.skills) {
    if (!/^\.agents\/skills\/[a-z0-9-]+\/SKILL\.md$/.test(file)) throw new Error('Invalid registered skill path');
    validateSkill((await read(file)).toString(), file, pkg.version);
  }
  const changelog = (await read('CHANGELOG.md')).toString();
  if (!changelog.includes(`## [${pkg.version}] - `)) throw new Error('CHANGELOG.md is missing the application version');
  const fingerprint = await sourceFingerprint(files, read);
  if (manifest.sourceFingerprint !== fingerprint) throw new Error('Application source changed after guidance review; run project:update with a summary and --reviewed');
  if (previous && priorManifest && priorManifest.sourceFingerprint !== fingerprint && !isNewer(pkg.version, previous.version)) {
    throw new Error('Application source changed without a version increase');
  }
  if (previous && isNewer(previous.version, pkg.version)) throw new Error('Application version cannot move backwards');
  return { version: pkg.version, skills: manifest.skills.length, staged };
}

async function updateProject(mode, argumentsList) {
  if (!argumentsList.includes('--reviewed')) throw new Error('Review AGENTS.md and relevant skills first, then supply --reviewed');
  const readText = file => readFile(path.join(projectRoot, file), 'utf8');
  const manifest = JSON.parse(await readText('.agent'));
  const pkg = JSON.parse(await readText('package.json'));
  const lock = JSON.parse(await readText('package-lock.json'));
  const parts = versionParts(pkg.version);
  const value = key => argumentsList[argumentsList.indexOf(key) + 1];
  if (mode === 'update') {
    const bump = argumentsList.includes('--bump') ? value('--bump') : 'patch';
    const index = { major: 0, minor: 1, patch: 2 }[bump];
    if (index === undefined) throw new Error('--bump must be major, minor, or patch');
    const summary = argumentsList.includes('--summary') ? value('--summary') : '';
    if (!summary || summary.startsWith('--') || /[\r\n]/.test(summary)) throw new Error('Provide a one-line --summary describing the change');
    parts[index]++;
    for (let i = index + 1; i < 3; i++) parts[i] = 0;
    pkg.version = parts.join('.');
    let changelog = await readText('CHANGELOG.md');
    const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    const position = changelog.search(/^## \[/m);
    if (position < 0) throw new Error('Expected an existing version entry in CHANGELOG.md');
    changelog = `${changelog.slice(0, position)}## [${pkg.version}] - ${date}\n\n### Changed\n\n- ${summary}\n\n${changelog.slice(position)}`;
    await writeFile(path.join(projectRoot, 'CHANGELOG.md'), changelog);
  }
  const instructions = await readText('AGENTS.md');
  if (!/<!-- app-version: [\d.]+ -->/.test(instructions)) throw new Error('Missing AGENTS.md review marker');
  await writeFile(path.join(projectRoot, 'AGENTS.md'), instructions.replace(/<!-- app-version: [\d.]+ -->/, `<!-- app-version: ${pkg.version} -->`));
  for (const file of manifest.skills) {
    const skill = await readText(file);
    if (!/^  app-version: "[\d.]+"$/m.test(skill)) throw new Error(`${file}: missing review marker`);
    await writeFile(path.join(projectRoot, file), skill.replace(/^  app-version: "[\d.]+"$/m, `  app-version: "${pkg.version}"`));
  }
  lock.version = pkg.version;
  lock.packages[''].version = pkg.version;
  await writeFile(path.join(projectRoot, 'package.json'), JSON.stringify(pkg, null, 2) + '\n');
  await writeFile(path.join(projectRoot, 'package-lock.json'), JSON.stringify(lock, null, 2) + '\n');
  manifest.appVersion = pkg.version;
  manifest.sourceFingerprint = await sourceFingerprint(await walk(projectRoot), file => readFile(path.join(projectRoot, file)));
  const previous = git(['show', 'HEAD:package.json'], projectRoot, true);
  const priorManifest = git(['show', 'HEAD:.agent'], projectRoot, true);
  if (mode === 'sync' && previous && priorManifest && JSON.parse(priorManifest).sourceFingerprint !== manifest.sourceFingerprint && !isNewer(pkg.version, JSON.parse(previous).version)) {
    throw new Error('Source changes after the initial commit require project:update and a version increase');
  }
  await writeFile(path.join(projectRoot, '.agent'), JSON.stringify(manifest, null, 2) + '\n');
  const result = await checkProject();
  console.log(`Project ${result.version}: synchronized agent guidance, ${result.skills} skills, changelog, lockfile, and source fingerprint.`);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const mode = process.argv[2] ?? 'check';
    if (mode === 'check') {
      const result = await checkProject({ staged: process.argv.includes('--staged') });
      console.log(`Project ${result.version}: ${result.staged ? 'staged' : 'working-tree'} version, guidance, skills, and source consistency passed.`);
    } else if (mode === 'update' || mode === 'sync') await updateProject(mode, process.argv.slice(3));
    else throw new Error('Usage: project-maintenance.mjs check [--staged] | update --bump patch --summary "Change" --reviewed | sync --reviewed');
  } catch (error) {
    console.error(`Project check failed: ${error.message}`);
    process.exitCode = 1;
  }
}
