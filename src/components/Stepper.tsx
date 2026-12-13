/** A minus and a plus button for a number the page shows beside it. The labels say what each does ("Pause sooner", "Pause later"). */
export function Stepper({ decreaseLabel, increaseLabel, onDecrease, onIncrease, canDecrease = true, canIncrease = true }: {
  decreaseLabel: string
  increaseLabel: string
  onDecrease: () => void
  onIncrease: () => void
  canDecrease?: boolean
  canIncrease?: boolean
}) {
  return (
    <div className="stepper">
      <button type="button" className="stepper-button" aria-label={decreaseLabel} disabled={!canDecrease} onClick={onDecrease}>
        <span aria-hidden="true">−</span>
      </button>
      <button type="button" className="stepper-button" aria-label={increaseLabel} disabled={!canIncrease} onClick={onIncrease}>
        <span aria-hidden="true">+</span>
      </button>
    </div>
  )
}
