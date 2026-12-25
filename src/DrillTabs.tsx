const drills = [
  ['combos', 'Combos'],
  ['67', 'Six Seven'],
  ['rasengan', 'Rasengan'],
  ['trial', 'Time trial'],
] as const
export type Drill = (typeof drills)[number][0]

export function DrillTabs({ drill, choose }: { drill: Drill; choose: (drill: Drill) => void }) {
  return (
    <nav className="drillTabs" aria-label="Practice drills">
      {drills.map(([id, name]) => (
        <button key={id} aria-pressed={id === drill} onClick={() => choose(id)}>
          {name}
        </button>
      ))}
    </nav>
  )
}
