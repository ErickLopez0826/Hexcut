import './tooldemo.css'

export type ToolDemoKind =
  | 'split'
  | 'delete'
  | 'ripple'
  | 'duplicate'
  | 'detach'
  | 'silences'
  | 'scenes'
  | 'marker'
  | 'snap'

const WAVE_BARS_1 = [38, 76, 54, 92, 46] as const
const WAVE_BARS_2 = [48, 86, 62, 78, 40] as const
const WAVE_BARS_3 = [56, 88, 44, 72, 36] as const

function WaveBars({ heights }: { heights: readonly number[] }) {
  return (
    <div className="td-bars">
      {heights.map((h, idx) => (
        <div key={idx} className="td-bar" style={{ height: `${h}%` }} />
      ))}
    </div>
  )
}

/** Miniature looping CSS illustration showing before/after behavior of a timeline tool. */
export function ToolDemo({ kind }: { kind: ToolDemoKind }) {
  return (
    <div className={`td td-${kind}`} aria-hidden="true">
      {kind === 'split' && (
        <>
          <div className="td-clip td-split-l" />
          <div className="td-clip td-split-r" />
          <div className="td-blade" />
        </>
      )}

      {kind === 'delete' && (
        <>
          <div className="td-clip td-del-a" />
          <div className="td-gap-slot" />
          <div className="td-clip td-del-b" />
          <div className="td-clip td-del-c" />
        </>
      )}

      {kind === 'ripple' && (
        <>
          <div className="td-clip td-rip-a" />
          <div className="td-clip td-rip-b" />
          <div className="td-clip td-rip-c" />
        </>
      )}

      {kind === 'duplicate' && (
        <>
          <div className="td-clip td-dup-a" />
          <div className="td-clip td-dup-b" />
        </>
      )}

      {kind === 'detach' && (
        <>
          <div className="td-lane-divider" />
          <div className="td-clip td-det-video">
            <div className="td-det-embedded" />
          </div>
          <div className="td-clip td-det-audio" />
        </>
      )}

      {kind === 'silences' && (
        <>
          <div className="td-clip td-sil-w1">
            <WaveBars heights={WAVE_BARS_1} />
          </div>
          <div className="td-sil-flat td-sil-f1">
            <div className="td-flat-line" />
          </div>
          <div className="td-clip td-sil-w2">
            <WaveBars heights={WAVE_BARS_2} />
          </div>
          <div className="td-sil-flat td-sil-f2">
            <div className="td-flat-line" />
          </div>
          <div className="td-clip td-sil-w3">
            <WaveBars heights={WAVE_BARS_3} />
          </div>
        </>
      )}

      {kind === 'scenes' && (
        <>
          <div className="td-clip td-sc-1" />
          <div className="td-clip td-sc-2" />
          <div className="td-clip td-sc-3" />
          <div className="td-sc-blade td-sc-blade-1" />
          <div className="td-sc-blade td-sc-blade-2" />
        </>
      )}

      {kind === 'marker' && (
        <>
          <div className="td-ruler" />
          <div className="td-clip td-mk-clip" />
          <div className="td-mk-line" />
          <div className="td-mk-hex hexagon" />
        </>
      )}

      {kind === 'snap' && (
        <>
          <div className="td-clip td-sn-a" />
          <div className="td-clip td-sn-b" />
          <div className="td-sn-guide" />
        </>
      )}
    </div>
  )
}
