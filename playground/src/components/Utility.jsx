import '../utilities.css'

export function UtilityList() {
  return (
    <ul>
      {['Small', 'Medium', 'Large'].map((size) => (
        <li key={size} className="utility flex border-2 transition-all min-h-[52px] px-4 py-2 text-lg text-amber-100 bg-emerald-800 hover:text-emerald-700 hover:opacity-50 md:px-6">{size}</li>
      ))}
    </ul>
  )
}
