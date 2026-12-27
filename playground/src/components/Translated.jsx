import { translations } from '../translations'

const Button = ({ className = 'translated-button', children }) => <button type="button" className={className}>{children}</button>
const Plus = () => <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><title>plus</title><path d="M5 0v10M0 5h10" stroke="currentColor" /></svg>

// Lao words from a translation file: two keys there say the same, so only the key named here tells them apart.
export function Translated() {
  const t = translations.lo
  return (
    <>
      <p>
        <span className="translated">{t.bill_closed}</span> <Button>{t.cancel}</Button>
        <button type="button" className="icon-direct"><Plus /> {t.add_customer}</button>
        <Button className="icon-passed"><Plus /> {t.add_customer}</Button>
        <button type="button" className="icon-plain"><Plus /> Print the receipt</button>
      </p>
      <p className="mixed">Total due today <b>5</b></p>
    </>
  )
}
