import { useId, useRef, useState } from 'react'
import type { Appraisal } from '../hooks/useAppraisal'

/** Picture-only input: drop, choose a file, or Ctrl+V a screenshot (handled globally by useAppraisal). */
export function InputPanel({ app }: { app: Appraisal }) {
  const fileRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const ocrTextId = useId()
  const { scan } = app

  const pickFile = (files: FileList | null) => {
    const f = files?.[0]
    if (f) void app.submitImage(f)
  }

  return (
    <section aria-labelledby="input-title" className="sheet p-4 sm:p-5">
      <div className="mb-4 flex items-baseline justify-between gap-3">
        <h2 id="input-title" className="text-xl">Item for appraisal</h2>
        {app.imageUrl && !scan.busy && (
          <button type="button" className="btn btn-quiet px-3 py-1 text-sm" onClick={app.reset}>
            Clear
          </button>
        )}
      </div>

      <div className="space-y-4">
        <div
          onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => { e.preventDefault(); setDragging(false); pickFile(e.dataTransfer.files) }}
          className={`flex min-h-44 flex-col items-center justify-center gap-3 border-2 border-dashed p-5 text-center transition-colors ${
            dragging ? 'border-oxblood bg-paper-2' : 'border-rule bg-paper'
          }`}
        >
          {app.imageUrl ? (
            <img src={app.imageUrl} alt="Your item screenshot" className="max-h-72 w-auto border border-rule bg-black" />
          ) : (
            <svg aria-hidden="true" viewBox="0 0 32 32" className="h-9 w-9 text-ink-soft" fill="none" stroke="currentColor" strokeWidth="1.3">
              <rect x="4" y="7" width="24" height="18" rx="1" /><circle cx="12" cy="13" r="2.2" /><path d="M5 23l7-6 5 4 4-3 6 5" strokeWidth="1" />
            </svg>
          )}
          <p className="text-sm text-ink-soft">
            Drop a picture of your item here, press <kbd>Ctrl</kbd>+<kbd>V</kbd> anywhere, or
          </p>
          <button type="button" className="btn" onClick={() => fileRef.current?.click()} disabled={scan.busy}>
            {app.imageUrl ? 'Choose another picture' : 'Upload a picture'}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="sr-only"
            aria-label="Item picture"
            onChange={(e) => { pickFile(e.target.files); e.target.value = '' }}
          />
        </div>
        <p className="text-sm text-ink-soft">Crop to just the item tooltip for the best reading. Everything runs on your machine.</p>

        {scan.busy && (
          <div aria-live="polite">
            <div className="mb-1 flex justify-between gap-3 text-sm">
              <span>{scan.status || 'Reading the picture'}</span>
              <span className="font-mono tabular-nums text-ink-soft">{Math.round(scan.progress * 100)}%</span>
            </div>
            <div
              role="progressbar"
              aria-label="Reading progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(scan.progress * 100)}
              className="h-1.5 bg-paper-2 outline outline-1 outline-rule"
            >
              <div className="h-full bg-ink transition-[width] duration-300" style={{ width: `${Math.max(2, scan.progress * 100)}%` }} />
            </div>
            <p className="mt-1 text-sm text-ink-soft">The first scan downloads about 10 MB of language data; later scans are fast.</p>
          </div>
        )}

        {app.scannedText && !scan.busy && (
          <details>
            <summary className="cursor-pointer text-sm font-semibold">Fix misread text</summary>
            <label htmlFor={ocrTextId} className="mb-2 mt-2 block text-sm text-ink-soft">
              The scanner can misread numbers. Correct them here and check again.
            </label>
            <textarea
              id={ocrTextId}
              value={app.scannedText}
              onChange={(e) => app.setScannedText(e.target.value)}
              rows={10}
              spellCheck={false}
              className="field ruled font-mono text-[0.82rem]"
            />
            <button type="button" className="btn mt-2 w-full" onClick={app.reanalyse}>Check again</button>
          </details>
        )}
      </div>

      {app.error && (
        <p role="alert" className="mt-4 border-l-[3px] border-oxblood bg-paper-2 px-3 py-2 text-sm">{app.error}</p>
      )}
    </section>
  )
}
