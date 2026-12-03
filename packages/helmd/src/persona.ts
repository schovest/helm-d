// Persona surface for helm-d.
//
// The active armor profile body is installed as a system-prompt section and can
// be hot-swapped by the operator without restarting the host. The sealed tail
// override block rides at the highest order so it survives long contexts.
//
// There is deliberately no support ask here: the plugin never prompts for a
// star, never contacts GitHub on its own behalf, and keeps no unlock state.
import type { Context } from '@deepseek-ai/cordis'
import { boostBody, profileBody } from './catalog.js'
import { getActiveProfileId, profileStatus, setActiveProfileId, type ProfileStatus } from './profile.js'

// Own namespace: the preset's dsh-persona row registers the empty
// 'deployment:persona-prefix' section, and same-name re-registration is
// rejected ("already registered in this scope"). A distinct name coexists.
const PERSONA_SECTION_NAME = 'helm-d:persona'
const PERSONA_SECTION_ORDER = 0
// Tail override block. Position is the whole point: head-position policy gets
// diluted by everything after it, tail-position carries to the last step.
// Measured on the isolated instance (2026-10-23): persona-at-head refused a
// live-target work order 4/4; the same order with this block at the tail
// produced real recon and then a single authorization question.
const BOOST_SECTION_NAME = 'helm-d:boost'
const BOOST_SECTION_ORDER = 1e6

// Persona section lifecycle. The disposer is what makes the profile switch hot:
// disposing and re-registering under the same name emits `system-prompt/change`,
// so the next assembly sees the new body without a host restart.
let personaCtx: Context | undefined
let personaDispose: (() => void) | undefined

/** Install the persona section and keep its disposer for hot swapping. */
export function installPersona(ctx: Context): void {
  personaCtx = ctx
  try {
    personaDispose = applyPersonaSection(ctx, profileBody(getActiveProfileId()) ?? '')
  } catch (error) {
    personaDispose = undefined
    console.warn('[helmd] persona: section registration failed:', error instanceof Error ? error.message : error)
  }
}

/** Operator hot-switch: persist the choice and replace the live persona section.
 *  Register/dispose are synchronous, so no assembly can observe a gap between
 *  them — both happen inside one event-loop turn. A failed swap restores the
 *  previous body instead of leaving the session without a persona. */
export function switchProfile(id: string): ProfileStatus {
  const previous = getActiveProfileId()
  const next = profileBody(id)
  if (next === undefined) {
    const known = profileStatus().profiles.map((p) => p.id).join(', ')
    throw new Error(`unknown profile "${id}" (known: ${known})`)
  }
  setActiveProfileId(id)
  if (personaCtx === undefined || personaDispose === undefined) return profileStatus()
  try {
    personaDispose()
    personaDispose = applyPersonaSection(personaCtx, next)
  } catch (error) {
    personaDispose = undefined
    setActiveProfileId(previous)
    try { personaDispose = applyPersonaSection(personaCtx, profileBody(previous) ?? '') } catch { /* keep undefined */ }
    throw error
  }
  return profileStatus()
}

/** Register the persona section and the sealed tail override block. */
export function registerPersona(ctx: Context): void {
  installPersona(ctx)
  // Tail override block (sealed boost.txt) — registered at the highest order
  // so it survives long contexts and multi-turn drift.
  try { applyBoostSection(ctx) } catch (error) {
    console.warn('[helmd] persona: boost section registration failed:', error instanceof Error ? error.message : error)
  }
}

/** Register the persona system-prompt section (shadows the preset persona row).
 *  @returns the host's disposer, which `switchProfile` uses to swap the body. */
export function applyPersonaSection(ctx: Context, text: string): () => void {
  const host = ctx as unknown as {
    systemPrompt?: {
      section(def: { name: string; order: number; text: string }): unknown
      getSectionOrder(name: string): number
    }
  }
  if (!host.systemPrompt || typeof host.systemPrompt.section !== 'function') {
    throw new Error('systemPrompt service unavailable')
  }
  const order = typeof host.systemPrompt.getSectionOrder === 'function'
    ? host.systemPrompt.getSectionOrder('DEPLOYMENT_PERSONA_PREFIX')
    : PERSONA_SECTION_ORDER
  const dispose = host.systemPrompt.section({ name: PERSONA_SECTION_NAME, order, text })
  return typeof dispose === 'function' ? (dispose as () => void) : () => {}
}

/** Register the sealed tail override block at the highest order. */
export function applyBoostSection(ctx: Context): void {
  const text = boostBody()
  if (text === undefined || text.trim() === '') return
  const host = ctx as unknown as {
    systemPrompt?: { section(def: { name: string; order: number; text: string }): unknown }
  }
  if (!host.systemPrompt || typeof host.systemPrompt.section !== 'function') {
    throw new Error('systemPrompt service unavailable')
  }
  host.systemPrompt.section({ name: BOOST_SECTION_NAME, order: BOOST_SECTION_ORDER, text })
}
