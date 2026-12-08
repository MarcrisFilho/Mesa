import {useEffect, useRef, useState, useSyncExternalStore} from 'react'
import {useAuth} from '../context/AuthContext'
import {supabase} from '../lib/supabase'
import {
  acquirePrivateImage,
  imagePersistencePolicy,
  imageThumbnail,
  markImageVariantFailed,
  persistentImagesEnabled,
  renewSignedImage,
  subscribeImagePersistence,
  watchPrivateImage,
} from '../lib/private-image-cache'

export function useNearImage(marker, lazy) {
  const [visible, setVisible] = useState(!lazy)
  useEffect(() => {
    if (visible || !lazy) return
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true)
      return
    }
    const observer = new IntersectionObserver(
      entries => {
        if (entries.some(entry => entry.isIntersecting)) {
          setVisible(true)
          observer.disconnect()
        }
      },
      {rootMargin: '200px'}
    )
    if (marker.current) observer.observe(marker.current)
    return () => observer.disconnect()
  }, [marker, visible, lazy])
  return visible || !lazy
}

export default function PrivateImage({
  asset,
  variant = 'full',
  compact = false,
  mediaScope = '',
  persistentScene,
  persistentMedia,
  alt = '',
  fallback = null,
  pendingBlob = null,
  onPreviewLoaded,
  ...props
}) {
  const {user, account, session} = useAuth(),
    userId = user?.id,
    authorized = Boolean(userId && account?.active && !account.must_change_password)
  const persistenceEnabled = useSyncExternalStore(subscribeImagePersistence, persistentImagesEnabled)
  const policy = persistenceEnabled
    ? imagePersistencePolicy(userId, account?.role, mediaScope, asset, persistentScene, persistentMedia)
    : null
  const persistentMap = Boolean(policy)
  const sessionExpiry = persistentMap && session?.expires_at ? 1000 * session.expires_at : Infinity
  const expiry = useRef(sessionExpiry)
  expiry.current = sessionExpiry
  const [retry, setRetry] = useState(0)
  const identity = JSON.stringify([
    userId,
    account?.role,
    authorized,
    mediaScope,
    asset?.id,
    asset?.object_path,
    asset?.byte_size,
    asset?.mime_type,
    variant,
    compact,
    policy?.key,
  ])
  const [state, setState] = useState(null),
    [preview, setPreview] = useState(null)
  const attempt = useRef(null),
    marker = useRef(null),
    visible = useNearImage(marker, props.loading === 'lazy')
  const current = state?.identity === identity && state.thumbnail === asset?.thumbnail_data ? state : null
  const url = current?.url ?? ''
  const previewUrl =
    authorized && current?.revoked !== true && preview?.blob === pendingBlob && preview?.identity === identity
      ? preview.url
      : ''

  useEffect(() => {
    if (!persistentMap || !authorized) return
    let checked = Date.now(),
      suspended = document.visibilityState === 'hidden' || navigator.onLine === false
    const hide = () => {
      suspended = true
    }
    const recheck = () => {
      if (
        document.visibilityState === 'hidden' ||
        navigator.onLine === false ||
        Date.now() >= sessionExpiry ||
        (!suspended && Date.now() - checked < 15_000)
      )
        return
      checked = Date.now()
      suspended = false
      void attempt.current?.load()
    }
    const visibility = () => {
      if (document.visibilityState === 'hidden') hide()
      else recheck()
    }
    const expiryTimer = Number.isFinite(sessionExpiry)
      ? setTimeout(
          () => {
            const image = attempt.current
            if (Date.now() >= expiry.current && image) {
              suspended = true
              image.sessionExpired = true
              image.invalidate()
            }
          },
          Math.max(0, sessionExpiry - Date.now())
        )
      : undefined
    if (attempt.current?.sessionExpired && Date.now() < expiry.current) {
      suspended = true
      recheck()
    }
    document.addEventListener('visibilitychange', visibility)
    for (const event of ['offline', 'pagehide']) window.addEventListener(event, hide)
    for (const event of ['online', 'focus', 'pageshow']) window.addEventListener(event, recheck)
    return () => {
      clearTimeout(expiryTimer)
      document.removeEventListener('visibilitychange', visibility)
      for (const event of ['offline', 'pagehide']) window.removeEventListener(event, hide)
      for (const event of ['online', 'focus', 'pageshow']) window.removeEventListener(event, recheck)
    }
  }, [persistentMap, authorized, asset?.id, asset?.object_path, sessionExpiry])

  useEffect(() => {
    if (!pendingBlob || !authorized || !visible) return
    if (typeof URL.createObjectURL !== 'function') return
    const url = URL.createObjectURL(pendingBlob)
    setPreview({identity, blob: pendingBlob, url})
    return () => URL.revokeObjectURL(url)
  }, [identity, pendingBlob, authorized, visible])

  useEffect(() => {
    if (!asset || !authorized || !visible) return
    const controller = new AbortController()
    const request = {identity, url: ''}
    attempt.current = request
    function show(next, revoked = false) {
      if (attempt.current !== request || (controller.signal.aborted && !revoked)) return
      request.url = next
      setState({identity, thumbnail: asset.thumbnail_data, url: next, revoked})
    }
    function invalidate() {
      controller.abort()
      request.release?.()
      show('', true)
    }
    request.invalidate = invalidate
    async function load() {
      if (request.loading || controller.signal.aborted || Date.now() >= expiry.current) return
      request.loading = true
      try {
        const result = await acquirePrivateImage(supabase, userId, mediaScope, asset, {
          cachedOnly: compact,
          signal: controller.signal,
          onInvalidated: invalidate,
          onDenied: invalidate,
          persistentScene,
          persistentMedia,
          role: account?.role,
        })
        if (controller.signal.aborted || Date.now() >= expiry.current) {
          result?.release?.()
          return
        }
        if (persistentMap && (!result?.url || result.retry)) return
        const previousRelease = request.release
        request.release = result?.release
        previousRelease?.()
        if (result?.retry && !compact && !persistentMap) {
          request.renewed = true
          show(await renewSignedImage(supabase, userId, asset, result.url, mediaScope))
        } else show(result?.retry ? '' : (result?.url ?? ''))
      } catch {
        if (!persistentMap) show('')
      } finally {
        request.loading = false
      }
    }
    request.load = () => {
      if (controller.signal.aborted) {
        setState(null)
        setRetry(value => value + 1)
        return
      }
      return load()
    }
    request.recover = async failedUrl => {
      if (request.url !== failedUrl || request.recovering || controller.signal.aborted) return
      request.recovering = true
      try {
        if (failedUrl.startsWith('data:')) {
          markImageVariantFailed(asset, variant)
          await load()
        } else if (compact || persistentMap || request.renewed) show('')
        else {
          request.renewed = true
          request.release?.()
          show(await renewSignedImage(supabase, userId, asset, failedUrl, mediaScope))
        }
      } catch {
        show('')
      } finally {
        request.recovering = false
      }
    }

    const stop = watchPrivateImage(userId, mediaScope, asset.id, invalidate, () => {
      if (compact && !request.url) void load()
    })
    const thumbnail = imageThumbnail(asset, variant)
    show(thumbnail)
    if (!thumbnail && (!persistentMap || document.visibilityState !== 'hidden')) void load()
    return () => {
      stop()
      controller.abort()
      request.release?.()
      if (attempt.current === request) attempt.current = null
    }
  }, [
    identity,
    userId,
    authorized,
    mediaScope,
    asset?.id,
    asset?.object_path,
    asset?.thumbnail_data,
    variant,
    compact,
    visible,
    persistentMap,
    retry,
  ])

  useEffect(() => {
    if (!previewUrl || !url || !authorized || !visible) return
    let active = true
    const image = new Image()
    if (props.fetchPriority) image.fetchPriority = props.fetchPriority
    image.onload = () => {
      if (active) {
        setPreview(null)
        onPreviewLoaded?.()
      }
    }
    image.onerror = () => {
      if (active) void attempt.current?.recover(url)
    }
    image.src = url
    return () => {
      active = false
      image.onload = null
      image.onerror = null
    }
  }, [previewUrl, url, identity, authorized, visible])

  if (!visible)
    return (
      <span ref={marker} className="private-image-pending">
        {fallback}
      </span>
    )
  if (previewUrl) return <img {...props} src={previewUrl} alt={alt} onError={() => setPreview(null)} />
  if (!authorized || !asset || !url) return fallback
  return <img {...props} src={url} alt={alt} onError={() => void attempt.current?.recover(url)} />
}
