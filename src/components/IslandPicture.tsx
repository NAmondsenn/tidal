import { memo, useMemo } from 'react'

/**
 * An island picture: SVG markup put into the page as it is. That is safe here because the markup is built only from our own
 * data and numbers (src/islands/scenes.ts; any text in it is escaped by the kit). The markup goes in once per change: the
 * component skips renders with the same props, and React leaves the DOM alone while the string is the same, so a picture
 * re-renders only when what it shows changes. Named as one image for screen readers.
 */
export const IslandPicture = memo(function IslandPicture({ markup, label, className }: { markup: string; label: string; className?: string }) {
  const html = useMemo(() => ({ __html: markup }), [markup])
  return <div className={className ? `island-picture ${className}` : 'island-picture'} role="img" aria-label={label} dangerouslySetInnerHTML={html} />
})
