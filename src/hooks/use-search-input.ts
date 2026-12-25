'use client'

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type CompositionEvent,
} from 'react'

const DEFAULT_DELAY_MS = 300

export interface SearchInputProps {
  value: string
  onChange: (e: ChangeEvent<HTMLInputElement>) => void
  onCompositionStart: () => void
  onCompositionEnd: (e: CompositionEvent<HTMLInputElement>) => void
}

interface UseSearchInputOptions {
  initialValue?: string
  /** Called once typing settles. Return `false` to signal the value was not applied. */
  onCommit: (value: string) => void | false
  delay?: number
}

/**
 * Keeps the text shown in a search box separate from the keyword that was actually submitted.
 *
 * IME composition (Zhuyin, Japanese kana) fires a change event for every intermediate state, so
 * nothing is scheduled until the composition ends. English-only typing never exercises this path.
 */
export function useSearchInput({
  initialValue = '',
  onCommit,
  delay = DEFAULT_DELAY_MS,
}: UseSearchInputOptions) {
  const [value, setValue] = useState(initialValue)
  const valueRef = useRef(initialValue)
  const committedRef = useRef(initialValue)
  const composingRef = useRef(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const onCommitRef = useRef(onCommit)

  useEffect(() => {
    onCommitRef.current = onCommit
  })

  const cancel = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = null
  }, [])

  useEffect(() => cancel, [cancel])

  const update = useCallback(
    (next: string) => {
      valueRef.current = next
      setValue(next)
      cancel()
      if (composingRef.current) return
      timerRef.current = setTimeout(() => {
        timerRef.current = null
        if (next === committedRef.current) return
        if (onCommitRef.current(next) !== false) committedRef.current = next
      }, delay)
    },
    [cancel, delay],
  )

  const onChange = useCallback(
    (e: ChangeEvent<HTMLInputElement>) => update(e.target.value),
    [update],
  )

  const onCompositionStart = useCallback(() => {
    composingRef.current = true
    cancel()
  }, [cancel])

  // Chrome fires the last change event before compositionend, so the commit must be scheduled here.
  const onCompositionEnd = useCallback(
    (e: CompositionEvent<HTMLInputElement>) => {
      composingRef.current = false
      update(e.currentTarget.value)
    },
    [update],
  )

  /** Cancels the pending commit and returns the current text; the caller applies it. */
  const flush = useCallback(() => {
    cancel()
    committedRef.current = valueRef.current
    return valueRef.current
  }, [cancel])

  /** Replaces the text without committing. */
  const reset = useCallback(
    (next = '') => {
      cancel()
      valueRef.current = next
      committedRef.current = next
      setValue(next)
    },
    [cancel],
  )

  const inputProps: SearchInputProps = { value, onChange, onCompositionStart, onCompositionEnd }
  return { inputProps, flush, reset }
}
