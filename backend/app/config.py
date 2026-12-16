from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    brave_api_key: str = ""
    serpapi_key: str = ""
    searxng_url: str = ""

    data_dir: Path = Path("./data")
    alert_check_interval_hours: float = 6
    alerts_use_paid_providers: bool = False
    vapid_subject: str = "mailto:admin@localhost"
    max_pages_to_extract: int = 12
    # Optional shared secret. When set, the phone must send it (Settings → Access token).
    # Strongly recommended whenever the backend is reachable from the internet (e.g. via a tunnel).
    access_token: str = ""
    # Set to true when the backend is reachable from the internet (cloud hosting).
    # Then ACCESS_TOKEN is mandatory: without it every API call is refused.
    public_deploy: bool = False

    # politeness / performance
    request_timeout_s: float = 12.0
    per_host_concurrency: int = 2
    search_cache_minutes: int = 30
    user_agent: str = (
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 "
        "(KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1 ScentHunter/1.0 (personal price comparison)"
    )

    @property
    def db_path(self) -> Path:
        return self.data_dir / "scent_hunter.sqlite3"


settings = Settings()
settings.data_dir.mkdir(parents=True, exist_ok=True)
