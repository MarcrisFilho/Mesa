import React, {Profiler} from 'react'
import TestRenderer, {act} from 'react-test-renderer'
import {createServer} from 'vite'
import {median} from './support/median.mjs'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
const server = await createServer({server: {middlewareMode: true}, appType: 'custom', logLevel: 'silent'})
try {
  const {TabletopWorld} = await server.ssrLoadModule('/src/components/tabletop/TabletopWorld.jsx')
  const scene = {id: 'scene', name: 'Cena', width: 1600, height: 900, map_asset_id: null}
  const camera = {zoom: 1, x: 0, y: 0},
    handlers = {
      current: {
        clearSelection() {},
        clearMapPreview() {},
        clearTokenPreview() {},
        startToken() {},
        tokenMove() {},
        endToken() {},
        cancelToken() {},
      },
    }
  const tokenItems = Array.from({length: 40}, (_, index) => ({
    token: {
      id: `token-${index}`,
      x: 0.1 + index / 50,
      y: 0.5,
      size: 1,
      display_name: `Token ${index}`,
      visual_state: 'normal',
      name_visible: true,
    },
    x: 0.1 + index / 50,
    y: 0.5,
    size: 1,
    asset: null,
    selected: false,
    canMove: true,
    tokenBase: 52,
    pendingBlob: null,
  }))
  const world = {
    scene,
    fit: 0.5,
    camera,
    mapAsset: null,
    mapPreview: null,
    tokenItems,
    handlers,
    world: {current: null},
  }
  const measure = async Component => {
    const commits = []
    const view = resource =>
      React.createElement(
        'div',
        null,
        React.createElement('output', null, resource),
        React.createElement(
          Profiler,
          {
            id: 'world',
            onRender: (id, phase, actualDuration, baseDuration) => commits.push({phase, actualDuration, baseDuration}),
          },
          React.createElement(Component, world)
        )
      )
    let renderer
    await act(async () => {
      renderer = TestRenderer.create(view(20))
    })
    const mount = commits.at(-1)
    for (let value = 19; value >= 0; value--)
      await act(async () => {
        renderer.update(view(value))
      })
    const resourceUpdate = commits.slice(1)
    await act(async () => renderer.unmount())
    return {
      mountMs: +mount.actualDuration.toFixed(2),
      resourceCommits: resourceUpdate.length,
      resourceMedianMs: +median(resourceUpdate.map(item => item.actualDuration)).toFixed(3),
      resourceTotalMs: +resourceUpdate.reduce((sum, item) => sum + item.actualDuration, 0).toFixed(2),
    }
  }
  const before = await measure(TabletopWorld.type)
  const after = await measure(TabletopWorld)
  console.log(
    JSON.stringify(
      {tokens: 40, before, after, environment: 'React Profiler with react-test-renderer, isolated tabletop world'},
      null,
      2
    )
  )
} finally {
  await server.close()
}
