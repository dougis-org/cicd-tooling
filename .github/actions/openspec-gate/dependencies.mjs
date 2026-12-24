import { basename } from 'node:path/posix';
import { isDeepStrictEqual } from 'node:util';

const DEPENDENCY_FIELDS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies', 'overrides'];
const DOCKERFILE = /^Dockerfile(\..+)?$|\.Dockerfile$/;
const COMPOSE = /^(docker-)?compose.*\.ya?ml$/;
const FROM = /^(\s*FROM\s+(?:--\S+\s+)*)(\S+)(.*)$/i;
const STAGE = /^\s*FROM\s.*\sAS\s+(\S+)\s*$/i;
const ARG = /^(\s*ARG\s+(\w+)=)(["']?)[\w.:@-]+\3\s*$/i;
const INHERITED_ARG = /^\s*ARG\s+(\w+)\s*$/i;
const COMPOSE_IMAGE = /^(\s*(?:-\s+)?image:\s*)(["']?)([^\s"'#]+)\2(.*)$/;

export function isDependencyUpdate(file, read) {
  const name = basename(file.path);
  if (name === 'package-lock.json') return true;
  const normalize = normalizerFor(name);
  if (!normalize || file.status !== 'M') return false;
  try {
    return isDeepStrictEqual(normalize(read('before', file.path)), normalize(read('after', file.path)));
  } catch (error) {
    if (error instanceof SyntaxError) return false;
    throw error;
  }
}

function normalizerFor(name) {
  if (name === 'package.json') return withoutDependencies;
  if (DOCKERFILE.test(name)) return withoutBaseImageTags;
  if (COMPOSE.test(name)) return withoutComposeTags;
  return null;
}

function withoutDependencies(text) {
  const manifest = JSON.parse(text);
  for (const field of DEPENDENCY_FIELDS) delete manifest?.[field];
  return JSON.stringify(manifest); // Key order matters in `exports`.
}

function withoutComposeTags(text) {
  return text.split(/\r?\n/).map((line) => line.replace(COMPOSE_IMAGE, (_, start, quote, image, end) => `${start}${quote}${splitImage(image).name}${quote}${end}`));
}

function withoutBaseImageTags(text) {
  const lines = text.split(/\r?\n/);
  const images = lines.flatMap((line) => FROM.exec(line)?.[2] ?? []).map(splitImage);
  const tagArgs = variablesIn(images.map((image) => image.tag));
  const nameArgs = variablesIn(images.map((image) => image.name));
  const firstFrom = lines.findIndex((line) => FROM.test(line));
  const inheritedArgs = new Set(lines.slice(firstFrom + 1).flatMap((line) => INHERITED_ARG.exec(line)?.[1] ?? []));
  const stages = new Set();
  return lines.map((line, index) => {
    const arg = index < firstFrom && ARG.exec(line);
    if (arg && tagArgs.has(arg[2]) && !nameArgs.has(arg[2]) && !inheritedArgs.has(arg[2])) return arg[1];
    const from = FROM.exec(line);
    if (!from) return line;
    const { name } = splitImage(from[2]);
    const isStage = stages.has(name.toLowerCase());
    stages.add(STAGE.exec(line)?.[1].toLowerCase());
    return isStage ? line : `${from[1]}${name}${from[3]}`;
  });
}

function variablesIn(texts) {
  return new Set(texts.flatMap((text) => [...text.matchAll(/\$\{?(\w+)/g)].map((match) => match[1])));
}

// A colon before the last slash is a registry port, and one inside `${...}` is a default value.
function splitImage(image) {
  const masked = image.replace(/\$\{[^}]*\}/g, (variable) => variable.replace(/[^/]/g, '_'));
  const separator = /[:@]/g;
  separator.lastIndex = masked.lastIndexOf('/') + 1;
  const index = separator.exec(masked)?.index ?? image.length;
  return { name: image.slice(0, index), tag: image.slice(index) };
}
