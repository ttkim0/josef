# Josef

Predicted brain response for video. Upload a video, thumbnail or audio clip; Josef runs it through
[TRIBE v2](https://github.com/facebookresearch/tribev2) (Meta FAIR, 2026) and shows the predicted
cortical response second by second, summarised by region, by functional system and as comparable scores.

> Research prototype. TRIBE v2 is licensed CC BY-NC 4.0 (non-commercial). Scores are model predictions
> for an average brain and have not been validated against audience behaviour. See `/method` on the site.

## Layout

| Path | What |
| --- | --- |
| `app/`, `components/`, `lib/` | Next.js site: landing page, upload, scan console, A/B compare, method |
| `backend/server.py` | FastAPI worker: chunked uploads, job queue, results |
| `backend/pipeline.py` | ffmpeg preparation and TRIBE v2 inference |
| `backend/analysis.py` | Vertices → HCP-MMP areas → 13 systems → indices, moments, brain frames |
| `backend/atlas/` | Prebuilt atlas maps, system definitions, index weights, reference norms |
| `backend/fast.py` | Speed patches: cached fp16 video encoder, duration-based stride, fp16 text encoder |
| `backend/calibrate.py` | Builds reference norms from scans titled `ref: …` |
| `backend/reanalyze.py` | Recomputes finished scans from stored predictions after norms or weights change |
| `scripts/refset.py` | Assembles the reference clip set (manifest in `scripts/refset-manifest.json`) |
| `backend/start.sh` | Boots the worker on a GPU pod |
| `scripts/build_atlas.py` | Rebuilds `backend/atlas/atlas.npz` and `public/brain/cells.json` |

## How it runs

- **Website**: deployed on Vercel. The build also publishes the worker code at `/worker/`.
- **GPU worker**: a RunPod pod (24 GB GPU). Its start command is

  ```bash
  bash -c "curl -fsSL $SITE/worker/start.sh -o /start-josef.sh && SITE=$SITE bash /start-josef.sh"
  ```

  It installs dependencies into `/workspace`, downloads the models from Hugging Face, serves the API on
  port 8000, and re-downloads the worker code whenever a new site build changes it.
- The site talks to the worker at `NEXT_PUBLIC_JOSEF_API` (default in `lib/config.ts`).

The worker API has no authentication: anyone with the URL can submit scans, and anyone with a scan link
can open it. Add auth before sharing widely.

## Local development

```bash
npm install
npm run dev
```

## Sources

- d'Ascoli et al., 2026. *A foundation model of vision, audition, and language for in-silico neuroscience.* arXiv:2605.04326
- Glasser et al., 2016. *A multi-modal parcellation of human cerebral cortex.* Nature. (fsaverage5 resampling from the ENIGMA Toolbox)
- Yeo et al., 2011. *The organization of the human cerebral cortex estimated by intrinsic functional connectivity.* (CBIG)
