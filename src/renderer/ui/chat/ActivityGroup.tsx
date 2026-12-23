import { ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { formatStepCount, type ActivityBlock } from './activity.ts'

export function ActivityGroup({ block, active }: { block: ActivityBlock; active: boolean }) {
  const [expanded, setExpanded] = useState(false)

  if (active) {
    return (
      <div className="chat-activity is-live chamfer" role="status" aria-live="polite">
        <button
          type="button"
          className="chat-activity-toggle"
          aria-expanded={expanded}
          title={expanded ? 'Ocultar pasos' : 'Ver pasos realizados'}
          onClick={() => setExpanded((prev) => !prev)}
        >
          <span className="chat-activity-hex hexagon is-live" aria-hidden="true" />
          <span className="chat-activity-label">{block.current}</span>
          <span className="chat-activity-steps">{formatStepCount(block.total)}</span>
          <ChevronRight
            size={13}
            className={`chat-activity-chevron ${expanded ? 'is-open' : ''}`}
            aria-hidden="true"
          />
        </button>

        {expanded && (
          <ol className="chat-activity-detail">
            {block.runs.map((run, idx) => (
              <li key={`${block.id}-run-${idx}`} className="chat-activity-row">
                <span className="chat-activity-dot hexagon" aria-hidden="true" />
                <span className="chat-activity-row-label">{run.label}</span>
                {run.count > 1 && <span className="chat-activity-row-count">×{run.count}</span>}
              </li>
            ))}
          </ol>
        )}
      </div>
    )
  }

  return (
    <div className={`chat-activity chamfer ${expanded ? 'is-open' : ''}`}>
      <button
        type="button"
        className="chat-activity-toggle"
        aria-expanded={expanded}
        title={expanded ? 'Ocultar detalle de pasos' : 'Ver detalle de pasos'}
        onClick={() => setExpanded((prev) => !prev)}
      >
        <span className="chat-activity-hex hexagon" aria-hidden="true" />
        <span className="chat-activity-summary">{block.summary}</span>
        <ChevronRight
          size={13}
          className={`chat-activity-chevron ${expanded ? 'is-open' : ''}`}
          aria-hidden="true"
        />
      </button>

      {expanded && (
        <ol className="chat-activity-detail">
          {block.runs.map((run, idx) => (
            <li key={`${block.id}-run-${idx}`} className="chat-activity-row">
              <span className="chat-activity-dot hexagon" aria-hidden="true" />
              <span className="chat-activity-row-label">{run.label}</span>
              {run.count > 1 && <span className="chat-activity-row-count">×{run.count}</span>}
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}
