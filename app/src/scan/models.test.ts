import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CARD_CLASSES } from '../cards'
import { ANCHOR_STRIDE, detectCards } from './detect'
import { modelFiles, parseModelConfig } from './models'
import { DEFAULT_THRESHOLD } from './session'

const models = join(import.meta.dirname, '..', '..', 'public', 'models')
const shipped = (file: string) => JSON.parse(readFileSync(join(models, file), 'utf8')) as Record<string, unknown>

describe('the shipped models', () => {
  it('come each with its own config: the big tiny-v1 and the phone build’s small real-v8, both 640×384', () => {
    expect(parseModelConfig(shipped('banked-nano.json'))).toEqual({
      name: 'YOLOX-Tiny',
      threshold: 0.5,
      classes: [...CARD_CLASSES],
      inputW: 640,
      inputH: 384,
    })
    expect(parseModelConfig(shipped('banked-small.json'))).toEqual({
      name: 'YOLOX-Nano',
      threshold: 0.5,
      classes: [...CARD_CLASSES],
      inputW: 640,
      inputH: 384,
    })
    expect(shipped('banked-small.json').checkpoint).toMatch(/runs\/real-v8\//)
    expect(shipped('banked-nano.json').checkpoint).toMatch(/runs\/tiny-v1\//)
  })

  it('are the float16 exports, the small one about a fifth of the big', () => {
    expect(statSync(join(models, 'banked-nano.onnx')).size).toBe(10198374)
    expect(statSync(join(models, 'banked-small.onnx')).size).toBe(1960135)
  })

  it('load from their own files and config', () => {
    expect(modelFiles('big', '/')).toEqual({
      files: ['/models/banked-nano.onnx', '/models/banked-nano.fp32.onnx'],
      portraitFiles: ['/models/banked-nano-portrait.onnx', '/models/banked-nano-portrait.fp32.onnx'],
      config: '/models/banked-nano.json',
    })
    expect(modelFiles('small', '/')).toEqual({
      files: ['/models/banked-small.onnx', '/models/banked-small.fp32.onnx'],
      portraitFiles: [],
      config: '/models/banked-small.json',
    })
    // The phone build's other exports, from the phone server's folder.
    expect(modelFiles('tiny-v1-576', '/').config).toBe('/models-alt/tiny-v1-576/banked-nano.json')
  })
})

describe('a model’s config', () => {
  const base = { model: 'YOLOX-Nano', input: { shape: [1, 3, 352, 576] }, classes: ['n1', 'n2'] }

  it('gives the input size, the classes and the threshold, DEFAULT_THRESHOLD when it has none', () => {
    expect(parseModelConfig(base)).toEqual({
      name: 'YOLOX-Nano',
      threshold: DEFAULT_THRESHOLD,
      classes: ['n1', 'n2'],
      inputW: 576,
      inputH: 352,
    })
    expect(parseModelConfig({ ...base, threshold: 0.6 }).threshold).toBe(0.6)
  })

  it('refuses one the app cannot use', () => {
    expect(() => parseModelConfig({ ...base, input: { shape: [1, 3, 352] } })).toThrow(/input shape/)
    expect(() => parseModelConfig({ ...base, classes: ['n1', 'joker'] })).toThrow(/joker/)
    expect(() => parseModelConfig({ ...base, classes: [] })).toThrow(/no classes/)
    expect(() => parseModelConfig({ ...base, threshold: 2 })).toThrow(/threshold/)
    expect(() => parseModelConfig(null)).toThrow()
  })

  it('names the output columns the detections are read with', () => {
    // A model of three classes, in its own order: the anchor's top column is
    // its third, which this model calls x2.
    const classes = parseModelConfig({ ...base, classes: ['n5', 'n9', 'x2'] }).classes
    const out = new Float32Array(2 * (5 + classes.length))
    out.set([50, 50, 20, 30, 0.9, 0.1, 0.2, 0.95])
    expect(detectCards(out, 1, 0.5, classes).map((d) => d.cls)).toEqual(['x2'])
    // The app's own classes read the same column as n2, with another stride.
    const full = new Float32Array(ANCHOR_STRIDE)
    full.set([50, 50, 20, 30, 0.9, 0.1, 0.2, 0.95])
    expect(detectCards(full, 1, 0.5).map((d) => d.cls)).toEqual(['n2'])
  })
})
