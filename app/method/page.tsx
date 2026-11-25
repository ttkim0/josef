import meta from "@/backend/atlas/systems.json";
import idx from "@/backend/atlas/indices.json";

export const metadata = { title: "Method — Josef" };

const pct = (w: number) => `${Math.round(w * 100)}%`;
const sysName = (id: string) => meta.systems.find((s) => s.id === id)?.name ?? id;

export default function Method() {
  const indices = idx.indices as Record<string, { name: string; about: string; parts: Record<string, number> }>;
  return (
    <main className="l-page" style={{ paddingTop: 18, paddingBottom: 18 }}>
      <section className="l-panel white l-pad">
        <nav className="menu" aria-label="Main"><a className="link" href="/">Home</a><a className="link" href="/compare">Compare</a><a className="dot" href="/analyze" aria-label="Start a scan">↗</a></nav>
        <span className="pill caps">Method</span>
        <h1 className="display md" style={{ marginTop: 28, maxWidth: "14ch" }}>How a scan is made, <span className="ghost">and what it can’t tell you.</span></h1>

        <div className="method-grid">
          <p className="caps" style={{ margin: 0, maxWidth: 360 }}>Pipeline</p>
          <div className="acc">
            <details open><summary>1 · Prepare</summary><p>Video is re-encoded to H.264 at up to 854 px wide. A still image becomes a ten-second silent clip. Audio is extracted, and speech is transcribed in English with word-level timing (WhisperX).</p></details>
            <details open><summary>2 · Encode</summary><p>Three pretrained networks read the stimulus: V-JEPA 2 (video), Wav2Vec-BERT 2.0 (audio) and Llama 3.2-3B (words in context). These are the encoders TRIBE v2 was trained with.</p></details>
            <details open><summary>3 · Predict cortex</summary><p>TRIBE v2 maps those features to predicted fMRI activity on the fsaverage5 surface: 20,484 points across both hemispheres, one map per second, shifted five seconds to undo the lag of the blood-flow response. The prediction is for an average subject. See <a href="https://arxiv.org/abs/2605.04326" target="_blank" rel="noreferrer">d’Ascoli et al., 2026</a>.</p></details>
            <details open><summary>4 · Name regions</summary><p>Each point is assigned to one of 360 areas of the HCP-MMP 1.0 atlas (Glasser et al., 2016). Areas are grouped into the {meta.systems.length} systems below. Points outside those systems are still shown on the brain but do not enter the scores.</p></details>
            <details open><summary>5 · Score</summary><p>System activity is standardised against a reference set of clips (σ = standard deviations from the reference average; a score out of 100 is the matching normal percentile). When no reference set is loaded, σ is relative to the clip itself and scores are hidden.</p></details>
          </div>
        </div>
      </section>

      <section className="l-panel l-pad">
        <span className="pill caps" style={{ background: "#fff" }}>Systems ({meta.systems.length})</span>
        <div className="acc" style={{ marginTop: 28 }}>
          {meta.systems.map((s) => (
            <details key={s.id} style={{ background: "#fff" }}>
              <summary>{s.name} <span className="caps ghost" style={{ marginLeft: "auto", marginRight: 18 }}>{s.short}</span></summary>
              <p>{s.function}<br />HCP-MMP areas: {s.regions.join(", ")}. {s.n_vertices.toLocaleString()} surface points.<br /><span style={{ color: "#888" }}>{s.ref}</span></p>
            </details>
          ))}
        </div>
      </section>

      <section className="l-panel white l-pad">
        <span className="pill caps">Indices</span>
        <div className="method-grid">
          <p className="caps" style={{ margin: 0, maxWidth: 360 }}>Every index is a fixed weighted sum of system σ values. The weights were chosen by hand from the literature. They are not fitted to outcomes.</p>
          <div className="acc">
            {Object.entries(indices).map(([k, v]) => (
              <details key={k} open><summary>{v.name}</summary><p>{v.about}<br />{Object.entries(v.parts).map(([id, w]) => `${pct(w)} ${sysName(id)}`).join(" + ")}</p></details>
            ))}
            <details open><summary>Engagement</summary><p>{Object.entries(idx.engagement).map(([id, w]) => `${pct(w)} ${indices[id].name}`).join(" + ")}. Cognitive load and arousal are reported separately and are not part of engagement.<br />Hook = engagement over the first five seconds. Hold = share of runtime with engagement above the reference average. Momentum = last third minus first third.</p></details>
            <details open><summary>Onset affect</summary><p>{idx.onset.about}</p></details>
          </div>
        </div>
      </section>

      <section className="l-panel l-pad">
        <span className="pill caps" style={{ background: "#fff" }}>Limits</span>
        <h2 className="display md" style={{ marginTop: 28 }}>Read before <span className="ghost">you trust a number.</span></h2>
        <div className="acc" style={{ marginTop: 36 }}>
          <details open style={{ background: "#fff" }}><summary>Not validated against behaviour</summary><p>No one has shown that these scores predict watch time, click-through, sharing or sales. Until Josef is tested against real audience data, use it to compare versions and generate hypotheses, not to forecast results. The planned test: fit a readout from these predictions to measured engagement on a public dataset such as SnapUGC (<a href="https://arxiv.org/abs/2410.00289" target="_blank" rel="noreferrer">Li et al., 2024</a>) and report held-out accuracy.</p></details>
          <details open style={{ background: "#fff" }}><summary>Faster than the paper’s settings</summary><p>To make long videos practical, the video encoder runs in half precision and once per second (once every two seconds for videos over five minutes) rather than twice per second. On a test clip, once-per-second predictions correlated 0.999 with the original setting (median across cortex) and once-per-two-seconds 0.986.</p></details>
          <details open style={{ background: "#fff" }}><summary>Cortex only</summary><p>The public TRIBE v2 weights predict the cortical surface. Striatum, amygdala and other subcortical structures central to reward and emotion are not modelled. That matters: in the one fMRI study that forecast YouTube watch time (<a href="https://doi.org/10.1073/pnas.1905178117" target="_blank" rel="noreferrer">Tong et al., 2020</a>), the strongest signal was in the nucleus accumbens.</p></details>
          <details open style={{ background: "#fff" }}><summary>An average brain</summary><p>The prediction is for an average of the training subjects, not for a demographic or for your audience.</p></details>
          <details open style={{ background: "#fff" }}><summary>Slow signal</summary><p>fMRI tracks blood flow, which smears events over several seconds. Frame-accurate claims are not supported.</p></details>
          <details open style={{ background: "#fff" }}><summary>Reverse inference</summary><p>Activity in a region does not prove a mental state. “Valuation” means orbitofrontal and medial prefrontal cortex were predicted to respond, not that a viewer wants the product.</p></details>
          <details open style={{ background: "#fff" }}><summary>Licence</summary><p>TRIBE v2 is published under CC BY-NC 4.0, which does not allow commercial use. Llama 3.2 is under Meta’s community licence. Josef is a research prototype.</p></details>
        </div>
        <div style={{ marginTop: 40 }}><a className="btn dark" href="/analyze">Scan a video <span className="arrow">↗</span></a></div>
      </section>
    </main>
  );
}
