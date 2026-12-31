# PetalID: Iris Species Classification

Classifies Iris flowers (setosa, versicolor, virginica) from sepal and petal measurements. Built for the CodeAlpha Data Science Internship (Task 1).

## Dataset
The Iris dataset bundled with scikit-learn: 150 samples, 4 features, 3 balanced classes.

## Approach
- Stratified 80/20 train-test split
- Four models compared with stratified 5-fold cross-validation on the training set
- Feature scaling inside each pipeline (where needed) to avoid data leakage
- Model selected on CV accuracy, then evaluated once on the test set

## Results
| Model | CV accuracy (mean ± std) |
|---|---|
| SVM (RBF) | 0.967 ± 0.017 |
| Logistic Regression | 0.958 ± 0.026 |
| KNN (k=5) | 0.958 ± 0.026 |
| Random Forest | 0.950 ± 0.031 |

**SVM test accuracy: 0.967** (29 of 30 correct). The single error is a versicolor predicted as virginica.

The models score very close to each other on this small dataset, so SVM's lead is not strong evidence that it is better.

![Confusion matrix](confusion_matrix.png)

## Run
```bash
pip install -r requirements.txt
python main.py
```
