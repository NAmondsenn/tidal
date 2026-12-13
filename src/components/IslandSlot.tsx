import type { ReactNode } from 'react'

/** The island card's frame: a sea-blue panel, two columns wide. Part 3 fills it; until then it says what is coming. */
export function IslandSlot({ className, children }: { className?: string; children?: ReactNode }) {
  return (
    <section className={className ? `card island-slot ${className}` : 'card island-slot'}>
      {children ?? <p className="island-slot-note">The island journey arrives in the next part of the build.</p>}
    </section>
  )
}
