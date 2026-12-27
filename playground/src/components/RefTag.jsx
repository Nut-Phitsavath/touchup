import { forwardRef, memo } from 'react'

// Library style: neither wrapper has a name of its own, so the picker only learns where each is used.
export const RefTag = forwardRef(({ label }, ref) => <b className="ref-tag" ref={ref}>{label}</b>)
export const MemoTag = memo(forwardRef(({ label }, ref) => <b className="memo-tag" ref={ref}>{label}</b>))
