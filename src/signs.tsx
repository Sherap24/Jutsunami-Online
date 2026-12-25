import type { Sign } from '../shared'
export const labels = { palm: 'Open palm', fist: 'Fist', peace: 'Peace', '67': 'Six Seven' }
export const tips = {
  palm: 'Spread all your fingers and face your palm toward the camera.',
  fist: 'Curl your fingers and show your knuckles.',
  peace: 'Raise only your index and middle fingers. Make a V.',
  '67': 'Palms up like two trays. Lift one, lower the other, then swap twice.',
}
export function Hand({ sign }: { sign: Sign }) {
  if (sign === '67')
    return (
      <span className="pair">
        {[0, 1].map((i) => (
          <svg
            key={i}
            className="hand"
            viewBox="0 0 54 58"
            fill="none"
            stroke="currentColor"
            strokeWidth="4"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden
          >
            <path d="M3 29h9l8-6q4-3 9-2l7 2q4 3 0 6H24l11 1 12-7q6-2 5 5L37 41q-2 2-8 2l-17-3-9 2" />
            <path d="M27 15V3l-6 6m6-6 6 6" />
          </svg>
        ))}
      </span>
    )
  return (
    <svg
      viewBox="0 0 64 64"
      aria-hidden="true"
      className="hand"
      stroke="currentColor"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="4"
    >
      {sign === 'palm' ? (
        <path d="M15 35V15a4 4 0 0 1 8 0v13V9a4 4 0 0 1 9 0v19V12a4 4 0 0 1 9 0v18V18a4 4 0 0 1 9 0v22c0 21-23 27-34 12L4 35q-2-9 6-6l9 10m0 9q2-12 14-12" />
      ) : sign === 'peace' ? (
        <path d="M26 31 19 10q1-9 8-4l10 22 7-21q6-6 9 1l-7 26q8 24-14 26Q17 60 12 45L8 35q0-7 7-4l6 10q2 7-5 7m1-16q0-7 7-4l4 6m-7 9q5 4 8-2m11-8H27q-4 9 10 9-7 1-7 9" />
      ) : (
        <path d="M12 34V22a5 5 0 0 1 10 0v8-14a5 5 0 0 1 10 0v12-11a5 5 0 0 1 10 0v13-8a5 5 0 0 1 10 0v15q0 9-7 14v6H21v-6L9 40q-4-11 5-11h19q1 10-12 10m1 0q10 2 10 9m1-13q6 5 9-4 4 5 10 1" />
      )}
    </svg>
  )
}
// Hidden signs carry no name in the page, for screen readers as well as sighted players.
export function Sequence({
  combo,
  index,
  show = 'next',
}: {
  combo: Sign[]
  index: number
  show?: 'next' | 'all' | 'done'
}) {
  return (
    <div className="sequence">
      {combo.map((s, i) => {
        const visible = i < index || show === 'all' || (show === 'next' && i === index)
        return (
          <div
            key={i}
            className={
              (i === index ? 'current' : i < index ? 'done' : '') + (visible ? '' : ' secret')
            }
            data-testid={i === index ? 'prompt' : undefined}
            data-sign={visible ? s : undefined}
            aria-label={visible ? undefined : 'Hidden sign'}
            role={visible ? undefined : 'img'}
          >
            {visible ? (
              <>
                <Hand sign={s} />
                <b>
                  {i < index ? '✓ ' : ''}
                  {labels[s]}
                </b>
              </>
            ) : (
              <span className="mystery">?</span>
            )}
          </div>
        )
      })}
    </div>
  )
}
