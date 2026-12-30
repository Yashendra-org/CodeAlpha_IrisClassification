import uuid
from django.conf import settings
from django.db import models


class PredictionRecord(models.Model):
    """Stores a single authenticated Iris classification run."""

    MODEL_CHOICES = [
        ("svm_rbf", "SVM (RBF)"),
        ("logistic_regression", "Logistic Regression"),
        ("knn_5", "KNN (k=5)"),
        ("random_forest", "Random Forest"),
    ]

    SPECIES_CHOICES = [
        ("setosa", "Iris setosa"),
        ("versicolor", "Iris versicolor"),
        ("virginica", "Iris virginica"),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="iris_predictions",
    )
    model_id = models.CharField(max_length=32, choices=MODEL_CHOICES)
    model_name = models.CharField(max_length=64)
    sepal_length = models.FloatField()
    sepal_width = models.FloatField()
    petal_length = models.FloatField()
    petal_width = models.FloatField()
    predicted_species = models.CharField(max_length=20, choices=SPECIES_CHOICES)
    confidence = models.FloatField()
    probabilities = models.JSONField(default=dict)
    consensus_agreement = models.CharField(max_length=32)
    note = models.CharField(max_length=240, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.user.email} · {self.predicted_species} ({self.model_name})"
