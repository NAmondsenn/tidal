import { Waves } from 'lucide-react'

/** The wave mark and the name, as in the header. */
export function Brand() {
  return (
    <div className="brand">
      <Waves className="brand-mark" size={26} aria-hidden="true" />
      <span>Tidal</span>
    </div>
  )
}
