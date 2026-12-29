"""Export the trained scikit-learn HistGradientBoostingClassifier into compact JSON.

Reads `gbdt_delay_model.joblib` and `model_metadata.json` from the Model Train folder
(or repository `ml/` fallback), exports all decision trees + categorical bitsets to
`src/lib/delayModelData.json`, and verifies exact numerical parity against scikit-learn.
"""

from __future__ import annotations

import argparse
import json
import math
import shutil
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_EXTERNAL_MODEL_DIR = Path(r"C:\Users\skuma\Downloads\Samagra\Model Train")
REPO_ML_DIR = REPO_ROOT / "ml"
OUTPUT_JSON_PATH = REPO_ROOT / "src" / "lib" / "delayModelData.json"


def resolve_model_dir(explicit_dir: str | None) -> Path:
    if explicit_dir:
        return Path(explicit_dir)
    if (DEFAULT_EXTERNAL_MODEL_DIR / "gbdt_delay_model.joblib").exists():
        return DEFAULT_EXTERNAL_MODEL_DIR
    return REPO_ML_DIR


def export_trees(pipeline) -> dict:
    preprocessor = pipeline.named_steps["preprocessor"]
    clf = pipeline.named_steps["classifier"]
    encoder = preprocessor.named_transformers_["cat"].named_steps["encoder"]
    categories = [[str(v) for v in col_cats] for col_cats in encoder.categories_]

    trees = []
    for row_preds in clf._predictors:
        tp = row_preds[0]
        nodes = []
        for node in tp.nodes:
            # Compact tuple:
            # [isLeaf, featureIdx, isCategorical, bitsetIdx, numThreshold, missingGoToLeft, left, right, value]
            nodes.append(
                [
                    int(node["is_leaf"]),
                    int(node["feature_idx"]),
                    int(node["is_categorical"]),
                    int(node["bitset_idx"]),
                    round(float(node["num_threshold"]), 8),
                    int(node["missing_go_to_left"]),
                    int(node["left"]),
                    int(node["right"]),
                    float(node["value"]),
                ]
            )
        bitsets = [int(word) for word in tp.raw_left_cat_bitsets[:, 0].tolist()]
        trees.append({"n": nodes, "b": bitsets})

    return {
        "categories": categories,
        "baseline": float(clf._baseline_prediction[0, 0]),
        "leadThresholds": [float(v) for v in clf._bin_mapper.bin_thresholds_[2]],
        "trees": trees,
    }


def evaluate_exported(model_data: dict, priority: str | None, repeated: str | None, lead_days: float | None) -> float:
    p_cats, r_cats = model_data["categories"]
    p_str = "None" if priority is None or (isinstance(priority, float) and math.isnan(priority)) else str(priority)
    r_str = "None" if repeated is None or (isinstance(repeated, float) and math.isnan(repeated)) else str(repeated)

    p_idx = p_cats.index(p_str) if p_str in p_cats else -1
    r_idx = r_cats.index(r_str) if r_str in r_cats else -1
    ld = None if lead_days is None or (isinstance(lead_days, float) and math.isnan(lead_days)) else float(lead_days)
    features = [p_idx, r_idx, ld]

    raw = float(model_data["baseline"])
    for tree in model_data["trees"]:
        nodes = tree["n"]
        bitsets = tree["b"]
        idx = 0
        while True:
            is_leaf, feat_idx, is_cat, bitset_idx, thresh, miss_left, left, right, value = nodes[idx]
            if is_leaf:
                raw += value
                break
            fv = features[feat_idx]
            if is_cat:
                ci = int(fv)
                if ci < 0:
                    go_left = miss_left == 1
                else:
                    go_left = 0 <= ci < 32 and ((bitsets[bitset_idx] >> ci) & 1) == 1
            else:
                if fv is None:
                    go_left = miss_left == 1
                else:
                    go_left = fv <= thresh
            idx = left if go_left else right

    return 1.0 / (1.0 + math.exp(-raw))


def verify_parity(pipeline, model_data: dict, model_dir: Path) -> float:
    frames = []
    for csv_name in ("train.csv", "test.csv"):
        csv_path = model_dir / csv_name
        if csv_path.exists():
            frames.append(pd.read_csv(csv_path, keep_default_na=True))

    edge_rows = []
    for p in ["Low", "Medium", "High", "Urgent", "Unknown"]:
        for r in ["None", "Daily", "Weekly", "Bi-weekly", "Monthly"]:
            for d in [np.nan, 0, 1, 3, 4, 5, 7, 10, 14, 20, 25]:
                edge_rows.append({"Priority": p, "Repeated Task": r, "allocated_lead_days": d})
    frames.append(pd.DataFrame(edge_rows))

    combined = pd.concat(frames, ignore_index=True)
    sk_probs = pipeline.predict_proba(combined[["Priority", "Repeated Task", "allocated_lead_days"]])[:, 1]
    ex_probs = np.array(
        [
            evaluate_exported(model_data, row["Priority"], row["Repeated Task"], row["allocated_lead_days"])
            for _, row in combined.iterrows()
        ]
    )
    max_diff = float(np.max(np.abs(sk_probs - ex_probs)))
    if max_diff > 1e-12:
        raise AssertionError(f"Parity check failed: max abs diff = {max_diff}")
    return max_diff


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--model-dir", default=None, help="Directory containing gbdt_delay_model.joblib")
    args = parser.parse_args()

    model_dir = resolve_model_dir(args.model_dir)
    model_path = model_dir / "gbdt_delay_model.joblib"
    meta_path = model_dir / "model_metadata.json"

    pipeline = joblib.load(model_path)
    raw_meta = json.loads(meta_path.read_text(encoding="utf-8"))
    cv = raw_meta.get("cv_metrics_train_only", {})

    exported = export_trees(pipeline)
    payload = {
        "modelClass": raw_meta.get("model_class", "HistGradientBoostingClassifier"),
        "trainingRows": raw_meta.get("training_rows", 0),
        "positiveClassRate": raw_meta.get("positive_class_rate", 0),
        "features": raw_meta.get("features", ["Priority", "Repeated Task", "allocated_lead_days"]),
        "metrics": {
            "rocAucOof": cv.get("roc_auc_oof", 0),
            "accuracyOof": cv.get("accuracy_oof", 0),
            "precisionOof": cv.get("precision_oof", 0),
            "recallOof": cv.get("recall_oof", 0),
            "f1Oof": cv.get("f1_oof", 0),
        },
        "permutationImportance": cv.get("permutation_importance_roc_auc", {}),
        **exported,
    }

    max_diff = verify_parity(pipeline, payload, model_dir)

    OUTPUT_JSON_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT_JSON_PATH.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")

    # Mirror source artifacts into ml/ so the repository always preserves the trained joblib model
    if model_dir.resolve() != REPO_ML_DIR.resolve():
        REPO_ML_DIR.mkdir(parents=True, exist_ok=True)
        shutil.copy2(model_path, REPO_ML_DIR / "gbdt_delay_model.joblib")
        shutil.copy2(meta_path, REPO_ML_DIR / "model_metadata.json")

    print(f"Exported GBDT model ({len(exported['trees'])} trees) -> {OUTPUT_JSON_PATH}")
    print(f"Verified exact parity vs scikit-learn: max_abs_diff = {max_diff:.3e}")
    print(f"JSON size: {OUTPUT_JSON_PATH.stat().st_size:,} bytes")


if __name__ == "__main__":
    main()
