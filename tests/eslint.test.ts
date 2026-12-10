/**
 * Tests for the shared ESLint configuration (`vueApp`, `src/eslint.js`): the accessibility rules, the compat rule on source only, the
 * optional Sui boundary, and a repository's own ignores. Each case lints a snippet with the real plugins and parsers.
 */
import { ESLint } from 'eslint'
import { describe, expect, it } from 'vitest'
import { vueApp } from '../src/eslint.js'

/**
 * An ESLint instance with the shared config and nothing else (no config file is read).
 * @param options - the options `vueApp` takes
 * @returns the instance
 */
function linter(options: Parameters<typeof vueApp>[0] = { name: 't' }) {
  return new ESLint({ cwd: process.cwd(), overrideConfigFile: true, overrideConfig: vueApp(options) as never })
}
/**
 * Lint a snippet and name what it reported.
 * @param code - the source text
 * @param filePath - the path it is linted as (which decides the file type and which config objects apply)
 * @param options - the options `vueApp` takes
 * @returns the rule id of every message (`fatal: …` for a parse error, so a broken snippet cannot read as clean)
 */
async function rules(code: string, filePath: string, options?: Parameters<typeof vueApp>[0]): Promise<string[]> {
  const [result] = await linter(options).lintText(code, { filePath })
  return result!.messages.map((m) => m.ruleId ?? `fatal: ${m.message}`)
}
/** A Vue single-file component around a template, with a script that uses its one function (so no unused-variable noise). */
const sfc = (template: string) => `<script setup lang="ts">\nconst f = (): void => {}\nf()\n</script>\n<template>\n${template}\n</template>\n`

describe('vueApp documentation rule (docs: true)', () => {
  // A function with no comment above it.
  const undocumented = 'export function add(a: number, b: number): number {\n  return a + b\n}\n'
  // The same function with a doc comment.
  const documented = '/** Add two numbers. */\nexport function add(a: number, b: number): number {\n  return a + b\n}\n'

  it('is off by default: an undocumented function is not reported', async () => {
    expect(await rules(undocumented, 'src/math.ts')).not.toContain('jsdoc/require-jsdoc')
  })

  it('with docs: true refuses an undocumented function and accepts a documented one', async () => {
    expect(await rules(undocumented, 'src/math.ts', { name: 't', docs: true })).toContain('jsdoc/require-jsdoc')
    expect(await rules(documented, 'src/math.ts', { name: 't', docs: true })).not.toContain('jsdoc/require-jsdoc')
  })

  it('with docs: true does not ask tests for comments', async () => {
    expect(await rules(undocumented, 'src/math.test.ts', { name: 't', docs: true })).not.toContain('jsdoc/require-jsdoc')
  })
})

describe('vueApp accessibility rules', () => {
  it('refuses an image without alternative text', async () => {
    expect(await rules(sfc('<img src="/a.png">'), 'src/ExampleView.vue')).toContain('vuejs-accessibility/alt-text')
  })

  it('refuses a click handler on a non-interactive element', async () => {
    expect(await rules(sfc('<div @click="f">x</div>'), 'src/ExampleView.vue')).toContain('vuejs-accessibility/click-events-have-key-events')
  })

  it('accepts a label that nests its control, and a button', async () => {
    expect(await rules(sfc('<label>Name <input type="text"></label>\n<button type="button" @click="f">Go</button>'), 'src/ExampleView.vue')).toEqual([])
  })

  it('refuses a control with no label', async () => {
    expect(await rules(sfc('<input type="text">'), 'src/ExampleView.vue')).toContain('vuejs-accessibility/form-control-has-label')
  })

  it('accepts a control inside UiFormField, which renders its label', async () => {
    const t = '<UiFormField id="x" label="Name"><template #default="{ attrs }"><input type="text" v-bind="attrs"></template></UiFormField>'
    expect(await rules(sfc(t), 'src/ExampleView.vue')).toEqual([])
  })

  it('accepts a label nesting a UiSelect', async () => {
    expect(await rules(sfc('<label>Network <UiSelect v-model="n" /></label>'), 'src/ExampleView.vue')).not.toContain('vuejs-accessibility/label-has-for')
  })

  it('leaves the deliberate role="list" workaround alone', async () => {
    expect(await rules(sfc('<ul role="list"><li>a</li></ul>'), 'src/ExampleView.vue')).toEqual([])
  })

  it('treats an underscore-prefixed unused variable as intentional', async () => {
    expect(await rules('const _x = 1\nexport {}\n', 'src/a.ts')).toEqual([])
    expect(await rules('const x = 1\nexport {}\n', 'src/a.ts')).toContain('@typescript-eslint/no-unused-vars')
  })
})

describe('vueApp compatibility and boundary', () => {
  it('runs eslint-plugin-compat on source, not on tests', async () => {
    const e = linter()
    expect(Object.keys((await e.calculateConfigForFile('src/a.ts'))!.rules ?? {})).toContain('compat/compat')
    expect(Object.keys((await e.calculateConfigForFile('tests/a.test.ts'))!.rules ?? {})).not.toContain('compat/compat')
  })

  /** A snippet the Sui boundary refuses and plain config accepts. */
  const tx = "import { Transaction } from '@mysten/sui/transactions'\nexport const t = new Transaction()\n"
  it('applies the Sui chain-access boundary only when asked', async () => {
    expect(await rules(tx, 'src/a.ts')).toEqual([])
    const withBoundary = await rules(tx, 'src/a.ts', { name: 't', sui: true })
    expect(withBoundary).toEqual(expect.arrayContaining(['@typescript-eslint/no-restricted-imports', 'no-restricted-syntax']))
  })

  it('lets a repo add its own ignores and extra config', async () => {
    const e = linter({ name: 't', ignores: ['docs/api/**'] })
    expect(await e.isPathIgnored('docs/api/x.ts')).toBe(true)
    expect(await e.isPathIgnored('src/x.ts')).toBe(false)
  })
})
