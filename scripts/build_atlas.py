"""Build the static brain assets used by the Josef backend and website.

Inputs (all public):
  - fsaverage5 surfaces shipped with nilearn (pial + sulcal depth)
  - HCP-MMP1 (Glasser et al., 2016) parcellation resampled to fsaverage5 (ENIGMA toolbox)
  - Yeo et al. (2011) 7-network parcellation on fsaverage5 (CBIG)

Outputs:
  backend/atlas/atlas.npz      vertex -> region / network / functional system / pixel-cell maps
  backend/atlas/systems.json   functional system definitions (regions, references)
  public/brain/cells.json      dot-matrix brain layout for the website (4 views)

TRIBE v2 predictions are on fsaverage5 with the left hemisphere first
(10242 vertices) followed by the right hemisphere (10242 vertices).
"""
import json
from pathlib import Path

import nibabel.freesurfer as fsio
import numpy as np
from nilearn import datasets, surface

ROOT = Path(__file__).resolve().parent.parent
HERE = Path(__file__).resolve().parent
NV = 10242

# Functional systems, defined as sets of HCP-MMP1 areas (both hemispheres).
# These are literature-based groupings used to summarise the predicted
# cortical response. They are descriptive labels, not validated biomarkers.
SYSTEMS = [
    {"id": "early_visual", "name": "Early visual", "short": "V1–V4",
     "regions": ["V1", "V2", "V3", "V4"],
     "function": "Low-level visual drive: contrast, edges, colour, spatial detail.",
     "ref": "Wandell et al., 2007; Glasser et al., 2016"},
    {"id": "motion", "name": "Visual motion", "short": "MT+",
     "regions": ["MT", "MST", "V4t", "FST", "V3CD", "LO3"],
     "function": "Motion energy, cuts, camera movement.",
     "ref": "Tootell et al., 1995; Huk et al., 2002"},
    {"id": "object_face", "name": "Faces & objects", "short": "FFC / ventral stream",
     "regions": ["FFC", "VVC", "PIT", "V8", "LO1", "LO2", "PH", "TE2p"],
     "function": "Faces, bodies, objects and written text in view.",
     "ref": "Kanwisher & Yovel, 2006; Grill-Spector & Weiner, 2014"},
    {"id": "scene", "name": "Scenes & places", "short": "PHA / RSC",
     "regions": ["PHA1", "PHA2", "PHA3", "VMV1", "VMV2", "VMV3", "RSC", "POS1", "DVT"],
     "function": "Spatial layout, environments, navigation context.",
     "ref": "Epstein & Kanwisher, 1998; Epstein & Baker, 2019"},
    {"id": "auditory", "name": "Auditory", "short": "A1 / belt",
     "regions": ["A1", "LBelt", "MBelt", "PBelt", "RI", "A4", "A5"],
     "function": "Sound energy: music, voice, effects.",
     "ref": "Moerel et al., 2014"},
    {"id": "language", "name": "Language", "short": "STS / IFG",
     "regions": ["44", "45", "47l", "IFJa", "IFSp", "55b", "SFL", "PSL", "STV",
                 "STSdp", "STSda", "STSvp", "STSva", "STGa", "TPOJ1", "TE1a"],
     "function": "Speech comprehension and meaning.",
     "ref": "Fedorenko et al., 2010; Huth et al., 2016"},
    {"id": "attention", "name": "Dorsal attention", "short": "FEF / IPS",
     "regions": ["FEF", "PEF", "IPS1", "LIPv", "LIPd", "VIP", "MIP", "AIP", "7PC", "7AL", "6a"],
     "function": "Goal-directed, sustained visual attention.",
     "ref": "Corbetta & Shulman, 2002"},
    {"id": "insula", "name": "Anterior insula", "short": "AVI / AAIC",
     "regions": ["AVI", "AAIC", "MI", "FOP4", "FOP5"],
     "function": "Arousal, aversion and bodily feeling. Lower activity at video onset forecast longer viewing in Tong et al., 2020.",
     "ref": "Craig, 2009; Tong et al., 2020"},
    {"id": "cingulate", "name": "Mid-cingulate", "short": "aMCC / dACC",
     "regions": ["a24pr", "p32pr", "a32pr", "p24pr"],
     "function": "Surprise, conflict and effort monitoring.",
     "ref": "Shackman et al., 2011; Seeley et al., 2007"},
    {"id": "control", "name": "Cognitive control", "short": "dlPFC",
     "regions": ["46", "p9-46v", "a9-46v", "9-46d", "8C", "IFSa", "i6-8", "8Av", "IFJp"],
     "function": "Working memory and effortful processing (mental load).",
     "ref": "Duncan, 2010; Cole et al., 2013"},
    {"id": "valuation", "name": "Valuation", "short": "OFC / vmPFC",
     "regions": ["OFC", "pOFC", "11l", "13l", "10v", "10r", "25", "s32", "a24"],
     "function": "Subjective value and affect (cortical part of the reward circuit).",
     "ref": "Bartra et al., 2013; Levy & Glimcher, 2012"},
    {"id": "social", "name": "Social & self", "short": "mPFC / PCC / TPJ",
     "regions": ["9m", "10d", "d32", "7m", "v23ab", "d23ab", "31pv", "31pd",
                 "PGi", "PGs", "TPOJ2", "TPOJ3", "STSdp"],
     "function": "Thinking about people, intentions, stories and oneself.",
     "ref": "Buckner et al., 2008; Saxe & Kanwisher, 2003"},
    {"id": "memory", "name": "Memory", "short": "Medial temporal",
     "regions": ["H", "EC", "PreS", "PeEc", "ProS", "TF"],
     "function": "Encoding into long-term memory (medial temporal cortex).",
     "ref": "Squire et al., 2004; Hasson et al., 2008"},
    {"id": "somatomotor", "name": "Somatomotor", "short": "M1 / S1",
     "regions": ["4", "3a", "3b", "1", "2", "6d", "6mp", "6v"],
     "function": "Action observation and bodily simulation.",
     "ref": "Rizzolatti & Craighero, 2004"},
]

YEO7 = ["Visual", "Somatomotor", "Dorsal attention", "Ventral attention",
        "Limbic", "Frontoparietal", "Default"]


def main():
    fs = datasets.fetch_surf_fsaverage("fsaverage5")
    coords, sulc = [], []
    for hemi in ("left", "right"):
        coords.append(surface.load_surf_mesh(fs[f"pial_{hemi}"]).coordinates)
        sulc.append(surface.load_surf_data(fs[f"sulc_{hemi}"]))
    coords = np.concatenate(coords).astype(np.float32)  # (20484, 3) x=LR y=PA z=IS
    sulc = np.concatenate(sulc).astype(np.float32)

    # --- parcellations -----------------------------------------------------
    glasser = np.loadtxt(HERE / "glasser_360_fsa5.csv").astype(np.int16)
    names = (HERE / "glasser_360_names.csv").read_text().strip().split(",")
    assert glasser.shape == (2 * NV,) and len(names) == 360
    glasser[NV:][glasser[NV:] <= 180] = 0  # stray boundary labels
    glasser[:NV][glasser[:NV] > 180] = 0
    region_names = ["Unlabelled"] + names

    yeo = np.concatenate([
        fsio.read_annot(HERE / "lh.yeo7.annot")[0],
        fsio.read_annot(HERE / "rh.yeo7.annot")[0],
    ]).astype(np.int8)  # 0 = medial wall, 1..7 networks

    system = np.full(2 * NV, -1, dtype=np.int8)
    base = [n.split("_", 1)[1] for n in names]
    for si, s in enumerate(SYSTEMS):
        for r in s["regions"]:
            assert r in base, r
            for hemi_prefix in ("L_", "R_"):
                idx = names.index(hemi_prefix + r) + 1
                mask = glasser == idx
                # first assignment wins when an area is listed in two systems
                system[mask & (system == -1)] = si
        s["n_vertices"] = int((system == si).sum())

    # --- dot-matrix views --------------------------------------------------
    # Each view is an orthographic projection; a cell keeps the vertices that
    # are closest to the camera so hidden cortex does not bleed through.
    CELL = 2.4  # mm
    DEPTH_TOL = 9.0
    views = [
        ("left_lateral", slice(0, NV), "lateral"),
        ("right_lateral", slice(NV, 2 * NV), "lateral"),
        ("left_medial", slice(0, NV), "medial"),
        ("right_medial", slice(NV, 2 * NV), "medial"),
    ]
    cell_indptr, cell_vertices, layout = [0], [], []
    for vname, sl, kind in views:
        c = coords[sl]
        offset = sl.start
        is_left = vname.startswith("left")
        # camera on -x for left lateral / right medial, +x otherwise
        cam_neg_x = (is_left and kind == "lateral") or ((not is_left) and kind == "medial")
        depth = c[:, 0] if cam_neg_x else -c[:, 0]
        # screen x: anterior to the left for left-lateral, mirrored otherwise
        sx = -c[:, 1] if cam_neg_x else c[:, 1]
        sy = -c[:, 2]
        gx = np.floor((sx - sx.min()) / CELL).astype(int)
        gy = np.floor((sy - sy.min()) / CELL).astype(int)
        w, h = int(gx.max()) + 1, int(gy.max()) + 1
        cells = []
        order = np.lexsort((gx, gy))
        key = gy[order] * w + gx[order]
        bounds = np.flatnonzero(np.diff(key)) + 1
        for grp in np.split(order, bounds):
            d = depth[grp]
            keep = grp[d <= d.min() + DEPTH_TOL]
            # medial views: drop the medial wall (no cortex)
            if kind == "medial" and (yeo[keep + offset] == 0).mean() > 0.6:
                continue
            verts = keep + offset
            cell_vertices.extend(verts.tolist())
            cell_indptr.append(len(cell_vertices))
            sysvals = system[verts]
            sysvals = sysvals[sysvals >= 0]
            dom = int(np.bincount(sysvals).argmax()) if len(sysvals) else -1
            shade = float(np.clip((sulc[verts].mean() + 1.6) / 3.2, 0, 1))
            cells.append([int(gx[grp[0]]), int(gy[grp[0]]), round(1 - shade, 2), dom])
        layout.append({"id": vname, "w": w, "h": h, "cells": cells})

    n_cells = len(cell_indptr) - 1
    out = ROOT / "backend" / "atlas"
    out.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(
        out / "atlas.npz",
        glasser=glasser, yeo=yeo, system=system,
        cell_indptr=np.array(cell_indptr, dtype=np.int32),
        cell_vertices=np.array(cell_vertices, dtype=np.int32),
    )
    (out / "systems.json").write_text(json.dumps(
        {"systems": SYSTEMS, "yeo7": YEO7, "regions": region_names}, indent=1))
    pub = ROOT / "public" / "brain"
    pub.mkdir(parents=True, exist_ok=True)
    (pub / "cells.json").write_text(json.dumps(
        {"cell_mm": CELL, "n_cells": n_cells, "views": layout,
         "systems": [{k: s[k] for k in ("id", "name", "short", "function", "ref")} for s in SYSTEMS]},
        separators=(",", ":")))
    print("cells", n_cells, [(v["id"], v["w"], v["h"], len(v["cells"])) for v in layout])
    print("system coverage", [(s["id"], s["n_vertices"]) for s in SYSTEMS])
    print("unassigned", int((system == -1).sum()))


if __name__ == "__main__":
    main()
