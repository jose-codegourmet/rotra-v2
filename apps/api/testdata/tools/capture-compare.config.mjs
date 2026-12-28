// The shared capture config, for capture-compare.test.mjs only.
import base from './vitest.capture.config.mjs'

export default {
  ...base,
  test: { ...base.test, include: ['apps/api/testdata/tools/capture-compare.test.mjs'] },
}
