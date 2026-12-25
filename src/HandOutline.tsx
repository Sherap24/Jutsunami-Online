import type { Frame } from './vision'

// MediaPipe's 21 points: the wrist, then four per finger from thumb to little finger.
const lines = [
  [0, 1, 2, 3, 4],
  [0, 5, 6, 7, 8],
  [5, 9, 10, 11, 12],
  [9, 13, 14, 15, 16],
  [13, 17, 18, 19, 20],
  [0, 17],
]

/** Shows which hands the camera found. Drawn on this device only. */
export function HandOutline({ outline, found }: { outline: Frame['outline']; found: boolean }) {
  if (!outline) return null
  const { aspect, hands } = outline
  return (
    <svg
      className={'outline' + (found ? ' found' : '')}
      data-testid="outline"
      viewBox={`0 0 ${aspect * 100} 100`}
      aria-hidden
    >
      {hands.map((hand, i) => (
        <path
          key={i}
          d={lines
            .map((line) =>
              line
                .map((p, j) => (j ? 'L' : 'M') + hand[p].x * aspect * 100 + ' ' + hand[p].y * 100)
                .join(''),
            )
            .join('')}
        />
      ))}
    </svg>
  )
}
