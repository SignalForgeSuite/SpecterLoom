"""Application configuration loaded from local environment variables."""

from dataclasses import dataclass
from pathlib import Path
import os


PROJECT_ROOT = Path(__file__).resolve().parents[2]


@dataclass(frozen=True)
class Settings:
    app_name: str = "SpecterLoom"
    database_path: Path = PROJECT_ROOT / "data" / "specterloom.db"
    image_storage_path: Path = PROJECT_ROOT / "data" / "images"

    @classmethod
    def from_environment(cls) -> "Settings":
        configured_path = os.getenv("SPECTERLOOM_DATABASE_PATH")
        path = Path(configured_path).expanduser() if configured_path else cls.database_path
        return cls(database_path=path.resolve())


settings = Settings.from_environment()
