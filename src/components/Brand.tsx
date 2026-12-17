import icon from '../assets/icon.svg'

/** The app icon and the name, as in the header. The icon is the one in the browser tab. */
export function Brand() {
  return (
    <div className="brand">
      <img className="brand-mark" src={icon} width={28} height={28} alt="" />
      <span>Tidal</span>
    </div>
  )
}
