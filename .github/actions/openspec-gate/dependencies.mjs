import { basename } from 'node:path/posix';
import { isDeepStrictEqual } from 'node:util';

const DEPENDENCY_FIELDS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies', 'overrides'];
const DOCKERFILE = /^Dockerfile(\..+)?$|\.Dockerfile$/;
const COMPOSE = /^(docker-)?compose.*\.ya?ml$/;
const FROM = /^(\s*FROM\s+(?:--\S+\s+)*)(\S+)(.*)$/i;
const STAGE = /^\s*FROM\s.*\sAS\s+(\S+)\s*$/i;
const ARG = /^(\s*ARG\s+(\w+)=)(["']?)[\w.:@-]+\3\s*$/i;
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
  return manifest;
}

function withoutComposeTags(text) {
  return text.split(/\r?\n/).map((line) => line.replace(COMPOSE_IMAGE, (_, start, quote, image, end) => `${start}${quote}${splitImage(image).name}${quote}${end}`));
}

function withoutBaseImageTags(text) {
  const lines = text.split(/\r?\n/);
  const images = lines.flatMap((line) => FROM.exec(line)?.[2] ?? []).map(splitImage);
  const tagArgs = variablesIn(images.map((image) => image.tag));
  const nameArgs = variablesIn(images.map((image) => image.name));
  const stages = new Set(lines.flatMap((line) => STAGE.exec(line)?.[1].toLowerCase() ?? []));
  const firstFrom = lines.findIndex((line) => FROM.test(line));
  return lines.map((line, index) => {
    const arg = index < firstFrom && ARG.exec(line);
    if (arg && tagArgs.has(arg[2]) && !nameArgs.has(arg[2])) return arg[1];
    return line.replace(FROM, (match, start, image, end) => {
      const { name } = splitImage(image);
      return stages.has(name.toLowerCase()) ? match : `${start}${name}${end}`;
    });
  });
}

function variablesIn(texts) {
  return new Set(texts.flatMap((text) => [...text.matchAll(/\$\{?(\w+)/g)].map((match) => match[1])));
}

// A colon before the last slash is a registry port, and one inside `${...}` is a default value.
function splitImage(image) {
  const separator = /[:@]/g;
  separator.lastIndex = image.lastIndexOf('/') + 1;
  const index = separator.exec(image)?.index ?? image.length;
  const name = image.slice(0, index);
  const insideVariable = name.lastIndexOf('${') > name.lastIndexOf('}');
  return insideVariable ? { name: image, tag: '' } : { name, tag: image.slice(index) };
}
