import fs from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as sfc from '@vue/compiler-sfc';
import { transformSync } from 'esbuild';
import ts from 'typescript';

sfc.registerTS(() => ts);

// Compiles the real .vue files, so a test runs the screen that ships and not a copy of its logic.
function compileVue(url) {
  const filename = fileURLToPath(url);
  const { descriptor } = sfc.parse(fs.readFileSync(filename, 'utf8'), { filename });
  if (!descriptor.scriptSetup && !descriptor.script) {
    return sfc.compileTemplate({ source: descriptor.template.content, filename, id: filename }).code.replace('export function render', 'function render') + '\nexport default { render };';
  }
  const { content } = sfc.compileScript(descriptor, { id: filename, inlineTemplate: true });
  return transformSync(content, { loader: 'ts', format: 'esm', target: 'esnext' }).code;
}

registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith('.vue')) return { format: 'module', source: compileVue(url), shortCircuit: true };
    if (url.endsWith('.css')) return { format: 'module', source: '', shortCircuit: true };
    return nextLoad(url, context);
  },
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      if (
        (specifier.startsWith('./') || specifier.startsWith('../')) &&
        !/\.[a-z]+$/i.test(specifier)
      ) {
        return nextResolve(`${specifier}.ts`, context);
      }
      throw error;
    }
  },
});
