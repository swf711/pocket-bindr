/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useSearchInput } from '../use-search-input'

const onCommit = vi.fn<(q: string) => void | false>()
let api: ReturnType<typeof useSearchInput>

function Harness({ initialValue }: { initialValue?: string }) {
  const search = useSearchInput({ initialValue, onCommit })
  return (
    <>
      <input {...search.inputProps} />
      <button onClick={() => { api = search }}>expose</button>
    </>
  )
}

function setup(initialValue?: string) {
  const utils = render(<Harness initialValue={initialValue} />)
  fireEvent.click(screen.getByRole('button'))
  return { ...utils, input: screen.getByRole('textbox') as HTMLInputElement }
}

const type = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } })
const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms) })

beforeEach(() => {
  vi.useFakeTimers()
  onCommit.mockReset()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('useSearchInput', () => {
  it('commits once after typing settles while the text updates immediately', () => {
    const { input } = setup()
    for (const v of ['p', 'pi', 'pik']) {
      type(input, v)
      expect(input.value).toBe(v)
      wait(100)
    }
    expect(onCommit).not.toHaveBeenCalled()
    wait(300)
    expect(onCommit.mock.calls).toEqual([['pik']])
  })

  it('never commits during composition, then commits the final text', () => {
    const { input } = setup()
    fireEvent.compositionStart(input)
    for (const v of ['ㄏ', 'ㄏㄨ', 'ㄏㄨㄣ', '混']) {
      type(input, v)
      wait(1000)
    }
    expect(input.value).toBe('混')
    expect(onCommit).not.toHaveBeenCalled()
    fireEvent.compositionEnd(input)
    wait(300)
    expect(onCommit.mock.calls).toEqual([['混']])
  })

  it('commits once when a change event follows compositionend (Safari order)', () => {
    const { input } = setup()
    fireEvent.compositionStart(input)
    type(input, 'ㄏ')
    fireEvent.compositionEnd(input)
    type(input, '混')
    wait(300)
    expect(onCommit.mock.calls).toEqual([['混']])
  })

  it('cancels a pending commit when composition starts', () => {
    const { input } = setup()
    type(input, 'ex')
    fireEvent.compositionStart(input)
    wait(1000)
    expect(onCommit).not.toHaveBeenCalled()
  })

  it('does not commit when the text returns to the committed value', () => {
    const { input } = setup('abc')
    type(input, 'abcd')
    type(input, 'abc')
    wait(300)
    expect(onCommit).not.toHaveBeenCalled()
  })

  it('retries the same text when the previous commit was rejected', () => {
    onCommit.mockReturnValueOnce(false)
    const { input } = setup()
    type(input, 'abc')
    wait(300)
    type(input, 'ab')
    type(input, 'abc')
    wait(300)
    expect(onCommit.mock.calls).toEqual([['abc'], ['abc']])
  })

  it('flush returns the current text and drops the pending commit', () => {
    const { input } = setup()
    type(input, 'abc')
    expect(api.flush()).toBe('abc')
    wait(1000)
    expect(onCommit).not.toHaveBeenCalled()
  })

  it('reset replaces the text and drops the pending commit', () => {
    const { input } = setup()
    type(input, 'abc')
    act(() => api.reset(''))
    expect(input.value).toBe('')
    wait(1000)
    expect(onCommit).not.toHaveBeenCalled()
  })

  it('does not commit after unmount', () => {
    const { input, unmount } = setup()
    type(input, 'abc')
    unmount()
    wait(1000)
    expect(onCommit).not.toHaveBeenCalled()
  })
})
