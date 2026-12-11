import test from 'node:test'
import assert from 'node:assert/strict'
import {createElement} from 'react'
import TestRenderer, {act} from 'react-test-renderer'
import {createServer} from 'vite'
import react from '@vitejs/plugin-react'

async function loadWallet() {
  const vite = await createServer({
    configFile: false,
    server: {middlewareMode: true, hmr: false},
    appType: 'custom',
    optimizeDeps: {noDiscovery: true, include: []},
    plugins: [react()],
  })
  return {vite, module: await vite.ssrLoadModule('/src/components/character/WalletCounter.jsx')}
}

test('o dinheiro digitado aceita formato brasileiro e soma ou tira com + e -', async () => {
  const {vite, module} = await loadWallet()
  try {
    const {parseMoneyInput, clampMoney} = module
    assert.equal(parseMoneyInput('1.250', 0), 1250)
    assert.equal(parseMoneyInput('R$ 300', 0), 300)
    assert.equal(parseMoneyInput('+120', 500), 620)
    assert.equal(parseMoneyInput('-30', 500), 470)
    assert.equal(parseMoneyInput('-900', 500), 0)
    assert.equal(parseMoneyInput('', 500), 500)
    assert.equal(parseMoneyInput('abc', 500), null)
    assert.equal(clampMoney(undefined), 0)
    assert.equal(clampMoney(5e12), 1000000000)
  } finally {
    await vite.close()
  }
})

test('o contador soma e tira 50, e salva o que foi digitado só ao confirmar', async () => {
  const {vite, module} = await loadWallet()
  const previous = globalThis.IS_REACT_ACT_ENVIRONMENT
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const changes = []
  const props = {value: 100, editable: true, onChange: value => changes.push(value)}
  let renderer
  try {
    const WalletCounter = module.default
    await act(async () => {
      renderer = TestRenderer.create(createElement(WalletCounter, props))
    })
    const button = label => renderer.root.find(node => node.type === 'button' && node.props['aria-label'] === label)
    const input = () => renderer.root.findByType('input')
    await act(async () => button('Somar 50').props.onClick())
    await act(async () => button('Tirar 50').props.onClick())
    assert.deepEqual(changes, [150, 50])

    await act(async () => input().props.onFocus({target: {select() {}}}))
    await act(async () => input().props.onChange({target: {value: '1.250'}}))
    assert.deepEqual(changes, [150, 50], 'não salva enquanto digita')
    await act(async () => input().props.onBlur())
    assert.deepEqual(changes, [150, 50, 1250])

    await act(async () => input().props.onFocus({target: {select() {}}}))
    await act(async () => input().props.onChange({target: {value: '999'}}))
    await act(async () =>
      input().props.onKeyDown({key: 'Escape', preventDefault() {}, currentTarget: {blur: () => input().props.onBlur()}})
    )
    assert.deepEqual(changes, [150, 50, 1250], 'Esc descarta o que foi digitado')

    await act(async () => renderer.update(createElement(WalletCounter, {...props, value: 0})))
    assert.equal(button('Tirar 50').props.disabled, true, 'não fica negativo')

    await act(async () => renderer.update(createElement(WalletCounter, {...props, value: 1250, editable: false})))
    assert.equal(renderer.root.findAllByType('button').length, 0)
    assert.equal(input().props.readOnly, true)
    assert.equal(input().props.value, '1.250')
  } finally {
    await act(async () => renderer?.unmount())
    globalThis.IS_REACT_ACT_ENVIRONMENT = previous
    await vite.close()
  }
})
