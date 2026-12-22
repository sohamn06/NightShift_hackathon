import { useEffect, useState, type ReactNode } from 'react'

interface Props<T> {
  src: string
  parse: (text: string) => T
  children: (value: T) => ReactNode
}

export function Resource<T>(props: Props<T>) {
  const [attempt, retry] = useState(0)
  return <Request key={`${props.src}:${attempt}`} {...props} retry={() => retry(n => n + 1)} />
}

function Request<T>({ src, parse, children, retry }: Props<T> & { retry: () => void }) {
  const [result, setResult] = useState<{ value: T } | 'error'>()
  useEffect(() => {
    const controller = new AbortController()
    fetch(src, { signal: controller.signal }).then(async response => {
      if (!response.ok || response.headers.get('content-type')?.includes('text/html')) throw new Error()
      const value = parse(await response.text())
      if (!controller.signal.aborted) setResult({ value })
    }).catch(() => {
      if (!controller.signal.aborted) setResult('error')
    })
    return () => controller.abort()
  }, [src, parse])
  if (!result) return <p className="notice" role="status">Loading evidence…</p>
  if (result === 'error') return <div className="notice" role="alert">Could not load {src.split('/').pop()}. <button onClick={retry}>Retry</button></div>
  return children(result.value)
}
