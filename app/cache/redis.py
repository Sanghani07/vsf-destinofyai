import json
from typing import Dict, Any, Optional
import redis
from app.core.config import settings
from app.core.logging import logger

class RedisManager:
    """
    Manages Redis connections and operations.
    Falls back to local memory if Redis is unavailable.
    """
    _client: Optional[redis.Redis] = None
    _fallback_db: Dict[str, str] = {}  # In-memory fallback
    _is_fallback_mode: bool = False

    @classmethod
    def get_client(cls) -> redis.Redis:
        if cls._client is not None:
            return cls._client
            
        try:
            cls._client = redis.Redis.from_url(
                settings.REDIS_URL, 
                decode_responses=True,
                socket_connect_timeout=2.0
            )
            # Test connection
            cls._client.ping()
            cls._is_fallback_mode = False
            logger.info("Successfully connected to Redis server.")
        except Exception as e:
            logger.warning(f"Redis is unavailable: {e}. Falling back to in-memory cache.")
            cls._is_fallback_mode = True
            
        return cls._client # type: ignore

    @classmethod
    def is_healthy(cls) -> bool:
        if cls._is_fallback_mode:
            return False
        try:
            client = cls.get_client()
            if cls._is_fallback_mode:
                return False
            return bool(client.ping())
        except Exception:
            return False

    @classmethod
    def get(cls, key: str) -> Optional[str]:
        client = cls.get_client()
        if cls._is_fallback_mode:
            return cls._fallback_db.get(key)
        try:
            return client.get(key)
        except Exception as e:
            logger.error(f"Redis get failed for key {key}: {e}. Returning fallback value.")
            return cls._fallback_db.get(key)

    @classmethod
    def set(cls, key: str, value: str, ex: Optional[int] = None) -> bool:
        client = cls.get_client()
        if cls._is_fallback_mode:
            cls._fallback_db[key] = value
            return True
        try:
            return bool(client.set(key, value, ex=ex))
        except Exception as e:
            logger.error(f"Redis set failed for key {key}: {e}. Storing in fallback cache.")
            cls._fallback_db[key] = value
            return True

    @classmethod
    def get_device_state(cls, hospital_id: str, device_id: str) -> Optional[Dict[str, Any]]:
        key = f"state:{hospital_id}:{device_id}"
        val = cls.get(key)
        if val:
            try:
                return json.loads(val)
            except json.JSONDecodeError:
                return None
        return None

    @classmethod
    def set_device_state(cls, hospital_id: str, device_id: str, state: Dict[str, Any], expiry: int = 3600) -> None:
        key = f"state:{hospital_id}:{device_id}"
        cls.set(key, json.dumps(state), ex=expiry)

    @classmethod
    def get_device_location(cls, hospital_id: str, device_id: str) -> Optional[Dict[str, Any]]:
        key = f"location:{hospital_id}:{device_id}"
        val = cls.get(key)
        if val:
            try:
                return json.loads(val)
            except json.JSONDecodeError:
                return None
        return None

    @classmethod
    def set_device_location(cls, hospital_id: str, device_id: str, location: Dict[str, Any]) -> None:
        key = f"location:{hospital_id}:{device_id}"
        # Set without expiry so last known location is kept
        cls.set(key, json.dumps(location))
