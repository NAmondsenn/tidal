import type { ComponentPropsWithoutRef, ElementType } from 'react'

type CardProps<T extends ElementType> = { as?: T } & ComponentPropsWithoutRef<T>

/** The shared card (the .card class: the surface, the 1px border and the 22px corners). Add padding and layout with `className`. */
export function Card<T extends ElementType = 'section'>({ as, className, ...rest }: CardProps<T>) {
  const Tag: ElementType = as ?? 'section'
  return <Tag className={className ? `card ${className}` : 'card'} {...rest} />
}
