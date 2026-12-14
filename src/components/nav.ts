import { CalendarDays, ChartColumn, LayoutGrid, Map as MapIcon, Settings, type LucideIcon } from 'lucide-react'
import type { Path } from '../lib/router'

/** The pages in the top navigation and the phone's tab bar, in order.  */
export const NAV: readonly { to: Path; label: string; Icon: LucideIcon }[] = [
  { to: '/', label: 'Summary', Icon: LayoutGrid },
  { to: '/map', label: 'Map', Icon: MapIcon },
  { to: '/stats', label: 'Stats', Icon: ChartColumn },
  { to: '/exams', label: 'Exams', Icon: CalendarDays },
  { to: '/settings', label: 'Settings', Icon: Settings },
]
