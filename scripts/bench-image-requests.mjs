import {performance} from 'node:perf_hooks'
import {setPrivateImageScope, signedImage} from '../src/lib/private-image-cache.js'

// Six visible cards, 25 ms simulated per Storage signing request.
const thumbnail = Buffer.from('RIFF0000WEBP').toString('base64')
const assets = Array.from({length: 6}, (_, index) => ({id: `asset-${index}`, object_path: `owner/asset-${index}.webp`}))
let requests = 0
const client = {
  storage: {
    from: () => ({
      createSignedUrl: async path => {
        requests++
        await new Promise(resolve => setTimeout(resolve, 25))
        return {data: {signedUrl: `/signed/${path}`}, error: null}
      },
    }),
  },
}
const timed = async rows => {
  const started = performance.now()
  await Promise.all(rows.map(asset => signedImage(client, 'owner', asset, 'cover')))
  return Math.round((performance.now() - started) * 100) / 100
}
setPrivateImageScope('owner')
const beforeMs = await timed(assets),
  beforeRequests = requests
setPrivateImageScope('')
setPrivateImageScope('owner')
requests = 0
const afterMs = await timed(assets.map(asset => ({...asset, thumbnail_data: thumbnail})))
console.log(
  JSON.stringify(
    {
      visibleImages: assets.length,
      simulatedSignLatencyMs: 25,
      before: {storageSignRequests: beforeRequests, requestPathMs: beforeMs},
      after: {storageSignRequests: requests, requestPathMs: afterMs},
    },
    null,
    2
  )
)
setPrivateImageScope('')
