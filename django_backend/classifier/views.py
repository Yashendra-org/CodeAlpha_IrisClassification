from django.contrib.auth import authenticate
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.tokens import RefreshToken

from .ml_service import load_pipeline_bundle, predict_sample
from .models import PredictionRecord
from .serializers import PredictionInputSerializer, PredictionRecordSerializer, RegisterSerializer


def serialize_user(user):
    return {
        "id": str(user.id),
        "email": user.email,
        "fullName": f"{user.first_name} {user.last_name}".strip() or user.username,
        "organization": "Independent Researcher",
        "role": "researcher",
        "createdAt": user.date_joined.isoformat(),
        "predictionCount": user.iris_predictions.count(),
    }


class RegisterView(APIView):
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        serializer = RegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.save()
        refresh = RefreshToken.for_user(user)
        return Response(
            {"access": str(refresh.access_token), "refresh": str(refresh), "user": serialize_user(user)},
            status=status.HTTP_201_CREATED,
        )


class LoginView(APIView):
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        email = str(request.data.get("email", "")).strip().lower()
        password = str(request.data.get("password", ""))
        user = authenticate(username=email, password=password)
        if not user:
            return Response({"error": "Invalid email address or password."}, status=status.HTTP_401_UNAUTHORIZED)
        refresh = RefreshToken.for_user(user)
        return Response({"access": str(refresh.access_token), "refresh": str(refresh), "user": serialize_user(user)})


class MeView(APIView):
    def get(self, request):
        return Response({"user": serialize_user(request.user)})


class ModelsView(APIView):
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        bundle = load_pipeline_bundle()
        return Response(
            {
                "seed": 42,
                "selectedModelId": bundle["selectedModelId"],
                "selectedModelName": bundle["selectedModelName"],
                "liveBenchmarks": bundle["benchmarks"],
            }
        )


class PredictView(APIView):
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        serializer = PredictionInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        result = predict_sample(
            data["sepalLength"],
            data["sepalWidth"],
            data["petalLength"],
            data["petalWidth"],
            data["modelId"],
        )

        saved_record = None
        if data.get("save"):
            if not request.user.is_authenticated:
                return Response(
                    {"error": "Sign in to save predictions to your research log.", "prediction": result},
                    status=status.HTTP_401_UNAUTHORIZED,
                )
            agreed = sum(1 for item in result["consensus"] if item["predictedSpecies"] == result["predictedSpecies"])
            record = PredictionRecord.objects.create(
                user=request.user,
                model_id=result["modelId"],
                model_name=result["modelName"],
                sepal_length=data["sepalLength"],
                sepal_width=data["sepalWidth"],
                petal_length=data["petalLength"],
                petal_width=data["petalWidth"],
                predicted_species=result["predictedSpecies"],
                confidence=result["confidence"],
                probabilities=result["probabilities"],
                consensus_agreement=f"{agreed} / 4 models",
                note=data.get("note", ""),
            )
            saved_record = PredictionRecordSerializer(record).data

        return Response({"prediction": result, "savedRecord": saved_record})


class PredictionListCreateView(APIView):
    def get(self, request):
        queryset = PredictionRecord.objects.filter(user=request.user)
        species = request.query_params.get("species")
        model = request.query_params.get("model")
        if species and species != "all":
            queryset = queryset.filter(predicted_species=species)
        if model and model != "all":
            queryset = queryset.filter(model_id=model)
        serializer = PredictionRecordSerializer(queryset, many=True)
        return Response({"count": queryset.count(), "results": serializer.data})

    def post(self, request):
        serializer = PredictionInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        result = predict_sample(
            data["sepalLength"],
            data["sepalWidth"],
            data["petalLength"],
            data["petalWidth"],
            data["modelId"],
        )
        agreed = sum(1 for item in result["consensus"] if item["predictedSpecies"] == result["predictedSpecies"])
        record = PredictionRecord.objects.create(
            user=request.user,
            model_id=result["modelId"],
            model_name=result["modelName"],
            sepal_length=data["sepalLength"],
            sepal_width=data["sepalWidth"],
            petal_length=data["petalLength"],
            petal_width=data["petalWidth"],
            predicted_species=result["predictedSpecies"],
            confidence=result["confidence"],
            probabilities=result["probabilities"],
            consensus_agreement=f"{agreed} / 4 models",
            note=data.get("note", ""),
        )
        return Response(
            {"prediction": result, "savedRecord": PredictionRecordSerializer(record).data},
            status=status.HTTP_201_CREATED,
        )


class PredictionDetailView(APIView):
    def delete(self, request, pk):
        deleted, _ = PredictionRecord.objects.filter(pk=pk, user=request.user).delete()
        if not deleted:
            return Response({"error": "Prediction record not found."}, status=status.HTTP_404_NOT_FOUND)
        return Response({"ok": True, "deletedId": str(pk)})
