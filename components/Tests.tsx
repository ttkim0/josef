"use client";

import { useState } from "react";

const TESTS = [
  { k: "Thumbnail", d: "Upload two stills. Each is shown to the model for ten seconds; you get the difference in visual, face-and-object, salience and valuation response.",
    rows: [["Input", "Two images"], ["Read first", "Faces & objects, salience"], ["Typical run", "About a minute each"]] },
  { k: "Hook", d: "Upload two cuts of the first 30 seconds. Compare the first five seconds and where the response first sags.",
    rows: [["Input", "Two short videos"], ["Read first", "Hook, first dip"], ["Typical run", "A few minutes each"]] },
  { k: "Length", d: "Upload the long cut and the tight cut. Compare how much of the runtime stays above the reference average, and where each one loses the room.",
    rows: [["Input", "Two full videos"], ["Read first", "Hold, momentum, dips"], ["Typical run", "Scales with runtime"]] },
  { k: "Wardrobe & set", d: "Re-shoot or re-grade one scene with one thing changed. Everything else equal, the delta is that change.",
    rows: [["Input", "Two takes of one scene"], ["Read first", "Early visual, faces & objects"], ["Typical run", "A few minutes each"]] },
];

export default function Tests() {
  const [i, setI] = useState(0);
  const t = TESTS[i];
  return (
    <div className="tests">
      <div>
        <div className="tabs" role="tablist">
          {TESTS.map((x, k) => (
            <button key={x.k} role="tab" aria-selected={k === i} className={`tab ${k === i ? "on" : ""}`} onClick={() => setI(k)}>{x.k}</button>
          ))}
        </div>
        <p className="tab-body"><span className="num">{String(i + 1).padStart(2, "0")} / {String(TESTS.length).padStart(2, "0")}</span><span>{t.d}</span></p>
      </div>
      <div className="spec">
        <h4>A / B scan</h4>
        <small>{t.k} test</small>
        <dl>
          {t.rows.map(([a, b]) => (<div key={a}><dt>{a}</dt><dd>{b}</dd></div>))}
          <div><dt>Output</dt><dd>Score deltas for 6 indices and 13 systems</dd></div>
        </dl>
        <a className="btn dark" href="/analyze?mode=ab" style={{ width: "100%", marginTop: 14, justifyContent: "space-between" }}>Run an A / B scan <span className="arrow">↗</span></a>
      </div>
    </div>
  );
}
