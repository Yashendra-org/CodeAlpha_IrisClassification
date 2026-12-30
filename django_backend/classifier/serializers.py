from django.contrib.auth import get_user_model
from rest_framework import serializers
from .models import PredictionRecord

User = get_user_model()


class RegisterSerializer(serializers.Serializer):
    fullName = serializers.CharField(min_length=2, max_length=100)
    email = serializers.EmailField(max_length=160)
    organization = serializers.CharField(max_length=120, required=False, allow_blank=True, default="")
    password = serializers.CharField(write_only=True, min_length=8, max_length=128)

    def validate_email(self, value: str) -> str:
        normalized = value.strip().lower()
        if User.objects.filter(username=normalized).exists():
            raise serializers.ValidationError("An account with that email address already exists.")
        return normalized

    def create(self, validated_data):
        name_parts = validated_data["fullName"].strip().split(" ", 1)
        first_name = name_parts[0]
        last_name = name_parts[1] if len(name_parts) > 1 else ""
        return User.objects.create_user(
            username=validated_data["email"],
            email=validated_data["email"],
            password=validated_data["password"],
            first_name=first_name,
            last_name=last_name,
        )


class PredictionInputSerializer(serializers.Serializer):
    sepalLength = serializers.FloatField(min_value=0.5, max_value=12.0)
    sepalWidth = serializers.FloatField(min_value=0.5, max_value=10.0)
    petalLength = serializers.FloatField(min_value=0.1, max_value=12.0)
    petalWidth = serializers.FloatField(min_value=0.05, max_value=6.0)
    modelId = serializers.ChoiceField(
        choices=["svm_rbf", "logistic_regression", "knn_5", "random_forest"],
        default="svm_rbf",
    )
    note = serializers.CharField(max_length=240, required=False, allow_blank=True, default="")
    save = serializers.BooleanField(required=False, default=False)


class PredictionRecordSerializer(serializers.ModelSerializer):
    modelId = serializers.CharField(source="model_id")
    modelName = serializers.CharField(source="model_name")
    sepalLength = serializers.FloatField(source="sepal_length")
    sepalWidth = serializers.FloatField(source="sepal_width")
    petalLength = serializers.FloatField(source="petal_length")
    petalWidth = serializers.FloatField(source="petal_width")
    predictedSpecies = serializers.CharField(source="predicted_species")
    consensusAgreement = serializers.CharField(source="consensus_agreement")
    createdAt = serializers.DateTimeField(source="created_at")

    class Meta:
        model = PredictionRecord
        fields = [
            "id",
            "modelId",
            "modelName",
            "sepalLength",
            "sepalWidth",
            "petalLength",
            "petalWidth",
            "predictedSpecies",
            "confidence",
            "probabilities",
            "consensusAgreement",
            "note",
            "createdAt",
        ]
