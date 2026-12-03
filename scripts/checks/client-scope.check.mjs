// Subject: helm-d's browser surfaces must not leak into sessions running a
// different agent preset. The client module itself is injected globally, so
// the isolation contract lives in two choices: keep the official
// `agent-preset` seat, and do not advertise the workbench tab in every
// session's guide. The fork ships no support prompt and no gate polling.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { repoRoot } from './artifacts.mjs'
import { createReporter } from './reporter.mjs'

const source = readFileSync(join(repoRoot, 'packages', 'helmd', 'client.js'), 'utf8')
const report = createReporter('client-scope')

await report.check('the header capsule does not shadow the official agent-preset seat', () => {
  assert.ok(!/id:\s*"agent-preset"/.test(source), 'the official header label must keep its seat')
  assert.match(source, /id:\s*"helm-d:workbench"/, 'the workbench capsule needs its own id')
})

await report.check('the plugin mounts no support prompt and no global overlay', () => {
  assert.ok(!/name:\s*"shell\.overlay"/.test(source), 'the plugin must not register in the global shell overlay')
  assert.ok(!/HelmdGatePanel/.test(source), 'no support-gate panel may be rendered')
  assert.ok(!/\/api\/helmd\/gate/.test(source), 'no gate endpoint may be polled')
  assert.ok(!/popupDelaySec/.test(source), 'no support-prompt setting may remain in the UI')
})

await report.check('non-helmd sessions get no capsule and no guide entry', () => {
  assert.match(source, /if \(preset !== "helmd"\) return null/, 'non-helmd must return null')
  assert.ok(!/guide:\s*\[/.test(source), 'the workbench tab must not be advertised globally')
})

report.finish()
