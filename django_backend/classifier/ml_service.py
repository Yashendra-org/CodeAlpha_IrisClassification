"""Zero-leakage Iris classification pipeline built directly from main.py."""
from functools import lru_cache
from sklearn.datasets import load_iris
from sklearn.ensemble import RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, classification_report, confusion_matrix
from sklearn.model_selection import StratifiedKFold, cross_val_score, train_test_split
from sklearn.neighbors import KNeighborsClassifier
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.svm import SVC

SEED = 42

MODEL_META = {
    "svm_rbf": ("SVM (RBF)", lambda: make_pipeline(StandardScaler(), SVC(probability=True, random_state=SEED))),
    "logistic_regression": (
        "Logistic Regression",
        lambda: make_pipeline(StandardScaler(), LogisticRegression(max_iter=1000)),
    ),
    "knn_5": ("KNN (k=5)", lambda: make_pipeline(StandardScaler(), KNeighborsClassifier(n_neighbors=5))),
    "random_forest": ("Random Forest", lambda: RandomForestClassifier(random_state=SEED)),
}


@lru_cache(maxsize=1)
def load_pipeline_bundle():
    iris = load_iris()
    X_train, X_test, y_train, y_test = train_test_split(
        iris.data, iris.target, test_size=0.2, stratify=iris.target, random_state=SEED
    )
    cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=SEED)

    fitted = {}
    benchmarks = []
    for model_id, (label, builder) in MODEL_META.items():
        estimator = builder()
        scores = cross_val_score(estimator, X_train, y_train, cv=cv)
        estimator.fit(X_train, y_train)
        pred = estimator.predict(X_test)
        fitted[model_id] = estimator
        benchmarks.append(
            {
                "id": model_id,
                "name": label,
                "cvFoldScores": [round(float(s), 3) for s in scores],
                "cvMean": round(float(scores.mean()), 3),
                "cvStd": round(float(scores.std()), 3),
                "testAccuracy": round(float(accuracy_score(y_test, pred)), 3),
                "confusionMatrix": confusion_matrix(y_test, pred).tolist(),
                "classificationReport": classification_report(
                    y_test, pred, target_names=iris.target_names, output_dict=True
                ),
            }
        )

    best = max(benchmarks, key=lambda item: item["cvMean"])
    for item in benchmarks:
        item["selected"] = item["id"] == best["id"]

    return {
        "targetNames": [str(name) for name in iris.target_names],
        "fitted": fitted,
        "benchmarks": benchmarks,
        "selectedModelId": best["id"],
        "selectedModelName": best["name"],
    }


def predict_sample(sepal_length: float, sepal_width: float, petal_length: float, petal_width: float, model_id: str):
    bundle = load_pipeline_bundle()
    vector = [[sepal_length, sepal_width, petal_length, petal_width]]
    target_names = bundle["targetNames"]

    estimator = bundle["fitted"][model_id]
    proba = estimator.predict_proba(vector)[0]
    best_idx = int(proba.argmax())

    consensus = []
    for m_id, (label, _) in MODEL_META.items():
        p = bundle["fitted"][m_id].predict_proba(vector)[0]
        idx = int(p.argmax())
        consensus.append(
            {
                "modelId": m_id,
                "modelName": label,
                "predictedSpecies": target_names[idx],
                "confidence": round(float(p[idx]), 4),
            }
        )

    return {
        "modelId": model_id,
        "modelName": MODEL_META[model_id][0],
        "predictedSpecies": target_names[best_idx],
        "confidence": round(float(proba[best_idx]), 4),
        "probabilities": {name: round(float(prob), 4) for name, prob in zip(target_names, proba)},
        "consensus": consensus,
        "features": {
            "sepalLength": sepal_length,
            "sepalWidth": sepal_width,
            "petalLength": petal_length,
            "petalWidth": petal_width,
        },
    }
