# Six Seven comparison

The reported movement is two upturned palms moving up and down in opposite directions. At the old 8–11% separation threshold a small wave could never start, even with perfect finger landmarks. A second problem is that foreshortened fingers can disappear entirely from the hand detector.

## What other projects do

- [67 Duels](https://github.com/itsMarchus/67-Duels/blob/a258e45813a71699da510c8a809879b0def10afa/src/cv/repCounter.ts) sorts hands horizontally, retains the last high side through a neutral band, and counts reversals. Its [settings](https://github.com/itsMarchus/67-Duels/blob/a258e45813a71699da510c8a809879b0def10afa/src/cv/types.ts) use a 4% gap, 80 ms debounce and 180 ms grace. One moving hand can cross a stationary one.
- [dudha369/six-seven](https://github.com/dudha369/six-seven/blob/998ba1bc606fce83d07957a23cb28d50f593f56d/sixseven/core/detector.py) checks elbow bend and opposite changes in smoothed wrist heights from MediaPipe Pose. [6-7challange](https://github.com/TypeThe0ry/6-7challange/blob/184553fd9d3545e20b3c0cf44ad831030546e1d8/client/src/hooks/useRepCounter.js) tracks peaks for each wrist independently.
- [SixtySevenDetector](https://github.com/8ryuk/SixtySevenDetector/blob/9091b9ed5b03ffdca08aa1c15bbec872c4b052ff/src/detector.py) and [67-Detector](https://github.com/ShrikarSwami/67-Detector/blob/21aaf0fddcfe768f5c8a4523e999967b214570f4/sixty_seven_detector.py) track average wrist height. Equal and opposite movements cancel in that average.

## Public playtest tuning

After players reported missed small waves, the required change in vertical hand separation dropped from 11.5% to 9% of frame height. Per-hand travel now scales from 2.5% to 4%. Each hand must account for at least 18% of a crossing. For uneven resting heights the two evidence thresholds are 5% and 7.5%. Timing, two reversals, damage and cooldowns stay the same.

At ±2.6% displacement and a 620 ms cycle, the updated gate passed all 48 synthetic combinations below for both cupped palms and pose wrists. The previous 11.5% threshold missed this motion. The new wrist test also rejects all 48 traces at ±2.2%. A separate regression covers one big wave with small opposing noise on the other arm. Stronger jitter can still cause false activations. No physical-camera accuracy estimate is available.

## Historical controlled comparison

Counts are runs with at least one Six Seven activation or at least two 67 Duels reps out of 48 inputs per row. The comparison exercised the actual 67 Duels RepCounter with its documented thresholds, separately from its camera, UI and game. Both Jutsunami builds used their TemporalGate defaults without a prior calibration frame. These are constructed development examples. They cannot measure webcam accuracy, participant performance or the models' ability to detect a hand.

| Motion | Amplitude | Period (ms) | Jutsunami 292f6fa | 67 Duels | Revised |
|---|---:|---:|---:|---:|---:|
| Large | .12 | 850 | 48 | 48 | 48 |
| Compact | .036 | 620 | 0 | 48 | 48 |
| Fast | .08 | 420 | 32 | 48 | 48 |
| Uneven resting heights | .08 | 700 | 0 | 0 | 46 |
| Intermittent visibility | .10 | 800 | 32 | 36 | 48 |
| Both move together | .13 | 650 | 0 | 0 | 0 |
| Small jitter | .015 | 400 | 0 | 0 | 0 |
| One stationary | .12 | 750 | 0 | 48 | 0 |

The last three rows should stay at zero. Two uneven-height runs still missed. These examples informed development and are unsuitable as held-out evaluation data.

### Reproduction details

Use Node 24, the upturned hand fixture in tests/hand.ts, and fresh detectors per run. The compact, fast and intermittent cases are regression tests in tests/vision.test.ts. Run `npm test` from the repository root.

- For each combination of a 50, 67, 83 or 100 ms sample interval and phase index 0–11, sample from t = 0 through 1.8 periods.
- Set d = amplitude × cos(2π × (t / period + phase / 12)). Use left position (.3, .5 + d) and right (.7, .5 − d). Feed these positions to RepCounter and their upturned fixtures to each gate at 4:3 aspect ratio. The right fixture is mirrored.
- For uneven heights add .13 to the right y. For intermittent visibility omit the right observation on sample indices 1, 4, 7 and so on. For parallel motion use .5 + d on both sides. For a stationary hand use .5 on the right.

## Test with a real camera

Calibrate with one front-facing palm. Select Six Seven and start the drill. Keep your shoulders and elbows in view, turn your palms upward, and alternate naturally. The camera label changes to **Wrist tracking** when the pose fallback supplies the pair. It can see wrist movement but cannot verify the shape of an invisible hand. With both hands missing, bent-arm movements resembling the gesture could count.

Try compact, fast and uneven swaps, both hands moving together, and one still hand. Check results across devices and lighting. Keep video local. Measure misses and accidental hits with participant consent before drawing accuracy conclusions.
