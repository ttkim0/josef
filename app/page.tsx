import AmbientBrain from "@/components/AmbientBrain";
import SystemsCarousel from "@/components/SystemsCarousel";
import Tests from "@/components/Tests";
import { EXAMPLES } from "@/lib/config";
import meta from "@/backend/atlas/systems.json";

export default function Home() {
  const example = EXAMPLES[0];
  return (
    <main className="l-page" style={{ paddingTop: 18, paddingBottom: 18 }}>
      {/* hero */}
      <section className="l-panel hero l-pad">
        <nav className="menu" aria-label="Main">
          <a className="link" href="/method">Method</a>
          <a className="link" href="/compare">Compare</a>
          <a className="dot" href="/analyze" aria-label="Start a scan">↗</a>
        </nav>
        <div className="hero-brain"><AmbientBrain views={["left_lateral"]} /></div>
        <h1 className="display">
          Brain response for video <span className="ghost">before you publish</span>
        </h1>
        <div className="hero-meta caps">
          <span>In-silico neuroscience · Est. 2026</span>
          <span>( Josef )</span>
          <a href="#about">Scroll to explore ↓</a>
        </div>
        <div className="hero-foot">
          <div className="card">
            <div className="card-top">
              <div className="card-thumb"><AmbientBrain views={["right_lateral"]} /></div>
              <div>
                <h3>Cortical scan</h3>
                <p>Video, thumbnail or audio<br />One brain map per second</p>
              </div>
            </div>
            <div className="card-actions">
              <a className="btn dark" href="/analyze"><span className="arrow">↗</span> Start a scan</a>
              <a className="btn soft" href={example ? `/scan/${example.id}` : "/method"}>{example ? "See an example" : "How it works"}</a>
            </div>
            <div className="card-row"><span>Model: TRIBE v2</span><span>20,484 cortical points</span></div>
            <p className="card-note">A prediction from a research model. Not a measurement of anyone.</p>
          </div>
          <div className="hero-blurb">
            <p className="caps" style={{ margin: 0 }}>
              Josef runs your cut through a brain-encoding model trained on fMRI and shows which cortical systems it drives, second by second — so you can compare versions before an audience sees them.
            </p>
            <a className="btn dark" href="/analyze">Scan a video <span className="arrow">↗</span></a>
          </div>
        </div>
      </section>

      {/* about */}
      <section className="l-panel white l-pad" id="about">
        <div className="split"><span className="pill caps">About</span><span className="num">(01)</span></div>
        <div className="about-head">
          <h2 className="display md">We give every cut <br /><span className="ghost">a brain to watch it</span></h2>
          <div className="finds">
            <div className="stack">
              <i><AmbientBrain views={["left_lateral"]} /></i>
              <i><AmbientBrain views={["left_medial"]} /></i>
              <i className="plus">+</i>
            </div>
            <div><b>{meta.systems.length} systems</b><span className="caps">Tracked every second · both hemispheres</span></div>
          </div>
        </div>
        <div className="stats">
          <div className="stat-wide">
            <div className="disc"><span className="stat-big">1,117</span><span className="caps" style={{ marginTop: 14 }}>Hours of fMRI · behind the model</span></div>
            <div>
              <p>Recorded from 720 people watching and listening.</p>
              <span className="caps">TRIBE v2 · d’Ascoli et al., 2026</span>
            </div>
          </div>
          <div className="stat-round">
            <span className="stat-big" style={{ fontSize: "clamp(44px, 6vw, 96px)" }}>20K</span>
            <span className="caps">Cortical points</span>
            <p>Predicted for each second</p>
          </div>
        </div>
        <div className="claim">
          <p className="caps" style={{ margin: 0 }}>Vision, sound and words go in together. What comes out is the response of an average brain — mapped, timed and named by region.</p>
          <h2 className="display md">Every second gets <br /><span className="ghost">its own brain map.</span></h2>
        </div>
      </section>

      {/* systems */}
      <section className="l-panel white l-pad systems">
        <div className="split"><span className="num">(02)</span><span className="num">(02)</span></div>
        <h2 className="display md" style={{ marginTop: -8 }}>Every score begins <br /><span className="ghost">with where it fired.</span></h2>
        <SystemsCarousel />
      </section>

      {/* tests */}
      <section className="l-panel l-pad">
        <div className="split"><span className="pill caps on-paper" style={{ background: "#fff" }}>What to test (04)</span><span className="num">(03)</span></div>
        <h2 className="display md" style={{ marginTop: 28 }}>Change one thing. <br /><span className="ghost">See what moves.</span></h2>
        <p className="caps" style={{ maxWidth: 440, marginTop: 28 }}>Thumbnail, hook, runtime, wardrobe — upload both versions and Josef returns the difference, system by system.</p>
        <Tests />
      </section>

      {/* method */}
      <section className="l-panel white l-pad" id="method">
        <div className="split"><span className="pill caps">Method</span><span className="num">(04)</span></div>
        <h2 className="display md" style={{ marginTop: 28 }}>A prediction, <br /><span className="ghost">not a measurement.</span></h2>
        <div className="method-grid">
          <p className="caps" style={{ margin: 0, maxWidth: 380 }}>Josef is an instrument, and instruments have limits. These are ours, stated up front. <a href="/method" style={{ textDecoration: "underline" }}>Full method →</a></p>
          <div className="acc">
            <details open>
              <summary>What the model is</summary>
              <p>TRIBE v2 (Meta FAIR, 2026) combines V-JEPA 2 for video, Wav2Vec-BERT for audio and Llama 3.2 for language, and maps them onto the cortical surface. It was trained to predict fMRI recorded while people watched films and listened to stories.</p>
            </details>
            <details>
              <summary>What a score means</summary>
              <p>Predicted activity is averaged within {meta.systems.length} literature-defined cortical systems and compared with a reference set of clips. Composite scores are fixed weighted sums, published on the method page. They have not been validated against watch time, click-through or sales.</p>
            </details>
            <details>
              <summary>What it cannot see</summary>
              <p>Cortex only — no striatum or amygdala, so “reward” is read from orbitofrontal and medial prefrontal cortex. One average brain, not your audience. Roughly one-second resolution, smoothed by the slow blood-flow signal fMRI measures.</p>
            </details>
            <details>
              <summary>Licence</summary>
              <p>TRIBE v2 is released under CC BY-NC 4.0, which does not permit commercial use. Josef is a research prototype until that is resolved.</p>
            </details>
          </div>
        </div>
      </section>

      {/* footer */}
      <footer className="l-panel l-pad foot">
        <div className="foot-brain"><AmbientBrain views={["right_lateral"]} /></div>
        <h2 className="display md" style={{ position: "relative" }}>Have a cut? <br /><span className="ghost">Put a brain on it.</span></h2>
        <div style={{ marginTop: 34, position: "relative" }}><a className="btn dark" href="/analyze">Scan a video <span className="arrow">↗</span></a></div>
        <div className="foot-cols">
          <div><h5 className="caps">Product</h5><a href="/analyze">New scan</a><a href="/analyze?mode=ab">A / B scan</a><a href="/compare">Compare</a></div>
          <div><h5 className="caps">Science</h5><a href="/method">Method</a><a href="https://arxiv.org/abs/2605.04326" target="_blank" rel="noreferrer">TRIBE v2 paper ↗</a><a href="https://github.com/facebookresearch/tribev2" target="_blank" rel="noreferrer">Model code ↗</a></div>
          <div><h5 className="caps">Atlases</h5><span>HCP-MMP 1.0</span><span>Yeo 7 networks</span><span>fsaverage5</span></div>
        </div>
        <div className="wordmark">Josef</div>
        <div className="legal caps"><span>Research prototype</span><span>© 2026 Josef</span><a href="/method">Limits &amp; licence</a></div>
      </footer>
    </main>
  );
}
