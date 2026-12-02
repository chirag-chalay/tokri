const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const test = require('node:test')
const { runInNewContext } = require('node:vm')
const { crossedSwipeThreshold, productPosition, pullDirection } = require('../src/lib/catalogBrowsing.js')

test('product browsing follows the visible order and stops at either end', () => {
  const products = ['banana', { slug: 'mango' }, 'mango', 'grapes']
  assert.deepEqual(productPosition(products, 'mango'), { previous: 'banana', next: 'grapes', position: 2, total: 3 })
  assert.equal(productPosition(products, 'banana').previous, null)
  assert.equal(productPosition(products, 'grapes').next, null)
  assert.deepEqual(productPosition([], 'orange'), { previous: null, next: null, position: 1, total: 1 })
})

function simulatePull({ offset = 0, deltaX = 0, deltaY = 90, velocityY = 0, canceled = false, canGoBack = true } = {}) {
  const actions = []
  const scope = {
    useRef: (current) => ({ current }),
    usePanGesture: (config) => config,
    Animated: { Value: class {}, timing: () => ({ start() {} }) },
    GestureStateManager: { activate: () => actions.push('activate'), fail: () => actions.push('fail') },
    crossedSwipeThreshold,
    pullDirection,
    module: { exports: {} },
  }
  const source = readFileSync(join(__dirname, '../src/components/useCatalogPullBack.js'), 'utf8')
    .replace(/^import .*$/gm, '')
    .replace('export default function', 'module.exports = function')
  runInNewContext(source, scope)
  const { gesture, scrollOffset } = scope.module.exports({
    canGoBack: () => canGoBack,
    isFocused: () => true,
    goBack: () => actions.push('back'),
  }, {})
  scrollOffset.current = offset
  gesture.onTouchesDown({ allTouches: [{ absoluteX: 0, absoluteY: 0 }] })
  gesture.onTouchesMove({ allTouches: [{ absoluteX: deltaX, absoluteY: deltaY }] })
  if (actions.includes('activate')) gesture.onDeactivate({ canceled, translationY: deltaY, velocityY })
  return actions
}

test('pull-down returns only at the top with a committed downward gesture', () => {
  assert.deepEqual(simulatePull(), ['activate', 'back'])
  assert.deepEqual(simulatePull({ deltaY: 42, velocityY: 800 }), ['activate', 'back'])
  assert.deepEqual(simulatePull({ deltaY: 45 }), ['activate'])
  assert.deepEqual(simulatePull({ canceled: true }), ['activate'])
  assert.deepEqual(simulatePull({ offset: 120 }), ['fail'])
  assert.deepEqual(simulatePull({ deltaX: 90, deltaY: 9 }), ['fail'])
  assert.deepEqual(simulatePull({ deltaY: -90 }), ['fail'])
  assert.deepEqual(simulatePull({ canGoBack: false }), ['fail'])
})
