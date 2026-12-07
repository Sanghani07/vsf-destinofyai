import os
from typing import List, Union
from pydantic import AnyHttpUrl, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    PROJECT_NAME: str = "DESTINOFY Indoor Positioning Engine"
    VERSION: str = "1.0.0"
    API_V1_STR: str = "/api/v1"

    HOST: str = "0.0.0.0"
    PORT: int = 8000
    DEBUG: bool = False
    API_KEY: str = "dev_api_key_secret_123456"

    # CORS settings
    ALLOWED_HOSTS: Union[str, List[str]] = "*"

    @field_validator("ALLOWED_HOSTS", mode="before")
    @classmethod
    def assemble_cors_origins(cls, v: Union[str, List[str]]) -> Union[str, List[str]]:
        if isinstance(v, str) and not v.startswith("[") and v != "*":
            return [i.strip() for i in v.split(",")]
        return v

    # PostgreSQL database url
    DATABASE_URL: str = "postgresql+psycopg2://postgres:postgres@localhost:5432/destinofy"

    # Redis url
    REDIS_URL: str = "redis://localhost:6379/0"

    # Positioning parameters
    DEFAULT_K: int = 3
    DEFAULT_DISTANCE_METRIC: str = "euclidean"
    DEFAULT_MISSING_RSSI: int = -100
    MAX_MOVEMENT_SPEED_MPS: float = 4.0
    MIN_CONFIDENCE_THRESHOLD: float = 0.40
    FLOOR_HYSTERESIS_STABILITY_COUNT: int = 3
    LOCATION_HISTORY_PERSISTENCE_INTERVAL_SEC: int = 5
    STATE_EXPIRY_SEC: int = 3600
    STALE_LOCATION_TIMEOUT_SEC: float = 15.0
    REROUTING_THRESHOLD_METERS: float = 5.0
    REROUTING_DEBOUNCE_SEC: float = 4.0
    OUTLIER_THRESHOLD_METERS: float = 20.0

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=True,
        extra="ignore"
    )


settings = Settings()
