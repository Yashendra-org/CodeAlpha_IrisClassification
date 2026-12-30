from django.urls import path
from rest_framework_simplejwt.views import TokenRefreshView
from .views import (
    LoginView,
    MeView,
    ModelsView,
    PredictionDetailView,
    PredictionListCreateView,
    PredictView,
    RegisterView,
)

urlpatterns = [
    path("auth/register", RegisterView.as_view(), name="auth-register"),
    path("auth/login", LoginView.as_view(), name="auth-login"),
    path("auth/refresh", TokenRefreshView.as_view(), name="auth-refresh"),
    path("auth/me", MeView.as_view(), name="auth-me"),
    path("models", ModelsView.as_view(), name="models-list"),
    path("predict", PredictView.as_view(), name="predict"),
    path("predictions", PredictionListCreateView.as_view(), name="predictions-list-create"),
    path("predictions/<uuid:pk>", PredictionDetailView.as_view(), name="predictions-detail"),
]
