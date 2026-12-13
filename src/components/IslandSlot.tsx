import type { ReactNode } from 'react'

/** The island card's frame: a sea-blue panel, two columns wide. Part 3 fills it; until then it says what is coming. */
export function IslandSlot({ children }: { children?: ReactNode }) {
  return (
    <section className="card island-slot">
      {children ?? <p className="island-slot-note">The island journey arrives in the next part of the build.</p>}
    </section>
  )
}
