import { useRef, useState, type Ref } from 'react'

interface Props {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
  autoComplete: 'current-password' | 'new-password'
  /** Lets the form focus the field (after a refused sign-in). */
  inputRef?: Ref<HTMLInputElement>
  describedBy?: string
}

/** A password box with a Show / Hide button inside it. */
export function PasswordField({ id, label, value, onChange, autoComplete, inputRef, describedBy }: Props) {
  const [shown, setShown] = useState(false)
  const own = useRef<HTMLInputElement | null>(null)
  const setRef = (node: HTMLInputElement | null) => {
    own.current = node
    if (typeof inputRef === 'function') inputRef(node)
    else if (inputRef) inputRef.current = node
  }
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="password-wrap">
        <input
          id={id}
          ref={setRef}
          type={shown ? 'text' : 'password'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete={autoComplete}
          autoCapitalize="none"
          spellCheck={false}
          aria-describedby={describedBy}
          required
        />
        <button
          type="button"
          className="password-toggle"
          aria-pressed={shown}
          aria-label={shown ? 'Hide password' : 'Show password'}
          onClick={() => {
            setShown(!shown)
            own.current?.focus()
          }}
        >
          {shown ? 'Hide' : 'Show'}
        </button>
      </div>
    </div>
  )
}
