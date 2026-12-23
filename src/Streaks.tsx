export function Streaks() {
  return (
    <div aria-hidden className="streaks">
      {Array.from({ length: 65 }, (_, i) => (
        <i
          key={i}
          style={{
            top: ((i * 73) % 100) + '%',
            left: ((i * 47) % 100) + '%',
            width: (i % 6) + 2 + 'px',
            animationDelay: -i * 0.34 + 's',
            animationDuration: 4 + (i % 6) + 's',
          }}
        />
      ))}
    </div>
  )
}
