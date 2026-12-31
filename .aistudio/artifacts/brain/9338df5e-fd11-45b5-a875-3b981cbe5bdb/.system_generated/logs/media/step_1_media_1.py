"""Iris species classification: compare models with cross-validation, then test once."""
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from sklearn.datasets import load_iris
from sklearn.ensemble import RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import ConfusionMatrixDisplay, accuracy_score, classification_report
from sklearn.model_selection import StratifiedKFold, cross_val_score, train_test_split
from sklearn.neighbors import KNeighborsClassifier
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.svm import SVC

SEED = 42


def main():
    iris = load_iris()
    X_train, X_test, y_train, y_test = train_test_split(
        iris.data, iris.target, test_size=0.2, stratify=iris.target, random_state=SEED
    )

    # Scaling sits inside each pipeline, so it is fitted on training folds only.
    models = {
        "Logistic Regression": make_pipeline(StandardScaler(), LogisticRegression(max_iter=1000)),
        "SVM (RBF)": make_pipeline(StandardScaler(), SVC()),
        "KNN (k=5)": make_pipeline(StandardScaler(), KNeighborsClassifier()),
        "Random Forest": RandomForestClassifier(random_state=SEED),
    }
    cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=SEED)
    scores = {}
    for name, model in models.items():
        s = cross_val_score(model, X_train, y_train, cv=cv)
        scores[name] = s.mean()
        print(f"{name:20s} CV accuracy: {s.mean():.3f} +/- {s.std():.3f}")

    # Model is chosen on CV scores; the test set is used only for the final check.
    best = max(scores, key=scores.get)
    model = models[best].fit(X_train, y_train)
    pred = model.predict(X_test)
    print(f"\nSelected: {best}\nTest accuracy: {accuracy_score(y_test, pred):.3f}\n")
    print(classification_report(y_test, pred, target_names=iris.target_names))

    ConfusionMatrixDisplay.from_predictions(
        y_test, pred, display_labels=iris.target_names, cmap="Blues"
    )
    plt.title(f"Confusion Matrix: {best}")
    plt.tight_layout()
    plt.savefig("confusion_matrix.png", dpi=150)


if __name__ == "__main__":
    main()
